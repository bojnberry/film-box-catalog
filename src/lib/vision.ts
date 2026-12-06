import OpenAI from "openai";
import sharp from "sharp";
import {
  applyFormatHints,
  parseMediaFormat,
} from "./format";
import { normalizeTitle } from "./normalize";
import type { ScannedTitle } from "./scan-types";

export const SCAN_PROMPT = `Read the movie-case spines in this photo. Text may be upright, upside down, sideways, or mirrored. Ignore logos, barcodes, and catalogue numbers.

Return only JSON in this shape:
{"shelfFormat":"dvd","visibleCopies":1,"titles":[{"title":"Movie Name","format":"dvd","needsReview":false}]}

- Count visible physical cases and return one entry per case in photo order, top to bottom and left to right. Repeat a title when it appears on separate cases.
- Use the visible lettering to make your best reading. Mark uncertain readings with needsReview: true. If you see a case but cannot make a credible guess, keep its row with an empty title.
- Format values are dvd, bluray (including UHD/4K), vhs, or unknown. Use packaging and spine markings. Set shelfFormat to unknown for mixed or uncertain shelves.
- If no cases are distinguishable, return {"shelfFormat":"unknown","visibleCopies":0,"titles":[]}.`;

const DEFAULT_GROK_TIMEOUT_MS = 180_000;
const VISION_MAX_EDGE = 1800;

function grokTimeoutMs() {
  const configured = Number(process.env.XAI_VISION_TIMEOUT_MS);
  return Number.isSafeInteger(configured) && configured > 0 ? configured : DEFAULT_GROK_TIMEOUT_MS;
}

function addUnidentifiedCopies(titles: ScannedTitle[], count: unknown): ScannedTitle[] {
  if (typeof count !== "number" || !Number.isInteger(count) || count <= titles.length || count > 250) {
    return titles;
  }
  return [
    ...titles,
    ...Array.from({ length: count - titles.length }, (): ScannedTitle => ({ title: "", format: "unknown", needsReview: true })),
  ];
}

function parseTitleItem(item: unknown): ScannedTitle | null {
  if (typeof item === "string") {
    const title = item.trim();
    return normalizeTitle(title) ? { title, format: "unknown" } : null;
  }
  if (!item || typeof item !== "object") return null;

  const { title, format, name, needsReview } = item as { title?: unknown; format?: unknown; name?: unknown; needsReview?: unknown };
  const value = title === undefined ? name : title;
  if (typeof value !== "string" && value !== null) return null;
  const text = value?.trim() ?? "";
  return {
    title: normalizeTitle(text) ? text : "",
    format: parseMediaFormat(format),
    ...(needsReview === true ? { needsReview: true } : {}),
  };
}

function parseRows(items: unknown[]): ScannedTitle[] {
  return items.map(parseTitleItem).filter((row): row is ScannedTitle => row !== null);
}

export function parseTitles(content: string): ScannedTitle[] {
  const trimmed = content.trim();

  // Prefer object wrapper with shelfFormat
  const objectMatch = trimmed.match(/\{[\s\S]*\}/);
  if (objectMatch) {
    try {
      const parsed = JSON.parse(objectMatch[0]) as {
        shelfFormat?: unknown;
        visibleCopies?: unknown;
        titles?: unknown;
        movies?: unknown;
      };
      const list = Array.isArray(parsed.titles)
        ? parsed.titles
        : Array.isArray(parsed.movies)
          ? parsed.movies
          : null;
      if (list) {
        const shelfFormat = parseMediaFormat(parsed.shelfFormat);
        const titles = addUnidentifiedCopies(parseRows(list), parsed.visibleCopies);
        return applyFormatHints(titles, {
          shelfFormat: shelfFormat === "unknown" ? null : shelfFormat,
          rawText: trimmed,
        });
      }
    } catch {
      // fall through to array parsing
    }
  }

  const jsonMatch = trimmed.match(/\[[\s\S]*\]/);
  if (!jsonMatch) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonMatch[0]) as unknown;
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  return applyFormatHints(parseRows(parsed), { rawText: trimmed });
}

export function getXaiApiKey(): string | undefined {
  return (
    process.env.XAI_API_KEY?.trim() ||
    process.env.GROK_API_KEY?.trim() ||
    undefined
  );
}

/** Make phone photos upright and use a common format for both vision engines. */
export function toVisionJpeg(buffer: Buffer): Promise<Buffer> {
  return sharp(buffer)
    .rotate()
    .resize({
      width: VISION_MAX_EDGE,
      height: VISION_MAX_EDGE,
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer();
}

function formatXaiError(error: unknown, timeoutMs: number): string {
  if (error instanceof OpenAI.APIConnectionTimeoutError) {
    return `No response within ${timeoutMs / 1000} seconds.`;
  }
  if (error instanceof OpenAI.APIError) {
    const detail =
      typeof error.error === "object" &&
      error.error &&
      "message" in error.error &&
      typeof (error.error as { message?: unknown }).message === "string"
        ? (error.error as { message: string }).message
        : error.message;
    if (error.status === 401 || error.status === 403) {
      return `Grok API auth failed (${error.status}). Check XAI_API_KEY in .env.local.`;
    }
    if (error.status === 402 || /credit|billing|balance/i.test(detail)) {
      return "Grok API needs credits — add funds at console.x.ai.";
    }
    if (error.status === 404 || /model/i.test(detail)) {
      return `Grok model error: ${detail}. Set XAI_VISION_MODEL if needed (default grok-4.7).`;
    }
    return error.status ? `API error (${error.status}): ${detail}` : detail;
  }
  if (error instanceof Error) return error.message;
  return "Unknown Grok API error";
}

/** Grok vision via xAI. Requires XAI_API_KEY from console.x.ai — not grok.com chat. */
export async function extractTitlesWithGrok(params: {
  buffer: Buffer;
  mimeType: string;
  instruction?: string;
  timeoutCapMs?: number;
}): Promise<ScannedTitle[]> {
  const apiKey = getXaiApiKey();
  if (!apiKey) {
    throw new Error("XAI_API_KEY is not set");
  }

  const model = process.env.XAI_VISION_MODEL?.trim() || "grok-4.7";

  const timeout = Math.min(grokTimeoutMs(), params.timeoutCapMs ?? Infinity);
  const client = new OpenAI({
    apiKey,
    baseURL: "https://api.x.ai/v1",
    timeout,
    maxRetries: 0,
  });

  let dataUrl: string;
  try {
    const jpeg = await toVisionJpeg(params.buffer);
    dataUrl = `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  } catch {
    throw new Error(
      "Could not convert that image to JPEG for Grok (try a JPG or PNG).",
    );
  }

  try {
    const response = await client.chat.completions.create({
      model,
      temperature: 0,
      messages: [
        {
          role: "user",
          content: [
            { type: "image_url", image_url: { url: dataUrl, detail: "high" } },
            { type: "text", text: params.instruction ? `${SCAN_PROMPT}\n\n${params.instruction}` : SCAN_PROMPT },
          ],
        },
      ],
    });
    return parseTitles(response.choices[0]?.message?.content ?? "");
  } catch (error) {
    throw new Error(formatXaiError(error, timeout), { cause: error });
  }
}
