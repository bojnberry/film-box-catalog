import OpenAI from "openai";
import sharp from "sharp";
import {
  applyFormatHints,
  parseMediaFormat,
} from "./format";
import { normalizeTitle } from "./normalize";
import type { ScannedTitle } from "./scan-types";

export const SCAN_PROMPT = `You are identifying physical movie media from a photo of boxes, cases, spines, or tapes.

Return ONLY valid JSON (no markdown) with this shape:
{
  "shelfFormat": "dvd" | "bluray" | "vhs" | "unknown",
  "visibleCopies": 1,
  "titles": [{"title":"Movie Name","format":"dvd"|"bluray"|"vhs"|"unknown","needsReview":false}]
}

How to set format — be aggressive when packaging evidence is present:
- "bluray" if you see Blu-ray / BLU-RAY / BD / 4K Ultra HD / UHD branding, slim Blu-ray case proportions, or blue-ish spine banners typical of Blu-ray.
- "dvd" if you see DVD / DVD VIDEO logos or classic DVD case art.
- "vhs" if these are videotape shells/clamshells (much thicker/boxier than disc cases), or VHS / Video Home System labeling.
- If the whole shelf/photo is clearly one media type, set shelfFormat to that type AND set every title's format to match.
- Only use "unknown" when there is truly no packaging cue.

Copy and title rules:
- First count the individual movie cases or tapes you can distinguish, shelf by shelf from left to right. Report that count in visibleCopies.
- Return exactly one row per visible copy, in shelf order. If two spines show the same title, include two rows even when their formats are identical.
- For a visible copy whose title is uncertain, give your best guess from visible letters or artwork and set needsReview to true. Leave title empty only if there is no credible guess. Keep the row in its original position.
- Do not invent titles, cases, or positions you cannot see.
- Prefer the main theatrical title (not studio names, ratings, barcodes, or the words DVD/Blu-ray/VHS themselves).
- If there are no distinguishable cases or tapes, return {"shelfFormat":"unknown","visibleCopies":0,"titles":[]}.`;

const DEFAULT_GROK_TIMEOUT_MS = 120_000;
const VISION_MAX_EDGE = 2048;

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
    .jpeg({ quality: 90, mozjpeg: true })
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
}): Promise<ScannedTitle[]> {
  const apiKey = getXaiApiKey();
  if (!apiKey) {
    throw new Error("XAI_API_KEY is not set");
  }

  const model = process.env.XAI_VISION_MODEL?.trim() || "grok-4.7";

  const timeout = grokTimeoutMs();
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
