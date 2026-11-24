import OpenAI from "openai";
import sharp from "sharp";
import { parseMediaFormat } from "./format";
import { normalizeTitle } from "./normalize";
import type { ScannedTitle } from "./scan-types";

export const SCAN_PROMPT = `You are reading movie titles from a photo of physical movie boxes, DVD/Blu-ray cases, VHS tapes, or shelf spines.
Return ONLY a JSON array of objects with this shape:
[{"title":"Movie Name","format":"dvd"|"bluray"|"vhs"|"unknown"}]
Rules:
- Prefer the main theatrical title (not studio names, ratings, or barcodes).
- Set format from packaging cues: DVD logo/case, Blu-ray / 4K UHD, or VHS tape/clamshell.
- If format is unclear, use "unknown".
- Keep titles as written on the box when possible.
- Skip unreadable or uncertain text.
- If nothing is readable, return [].
- No markdown, no commentary — JSON array only.`;

export function parseTitles(content: string): ScannedTitle[] {
  const trimmed = content.trim();
  const jsonMatch = trimmed.match(/\[[\s\S]*\]/);
  if (!jsonMatch) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonMatch[0]) as unknown;
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const seen = new Set<string>();
  const titles: ScannedTitle[] = [];
  for (const item of parsed) {
    let title = "";
    let format = parseMediaFormat("unknown");

    if (typeof item === "string") {
      title = item.trim();
    } else if (item && typeof item === "object") {
      const obj = item as { title?: unknown; format?: unknown; name?: unknown };
      if (typeof obj.title === "string") title = obj.title.trim();
      else if (typeof obj.name === "string") title = obj.name.trim();
      format = parseMediaFormat(obj.format);
    }

    if (!title) continue;
    const key = `${normalizeTitle(title)}::${format}`;
    if (!normalizeTitle(title) || seen.has(key)) continue;
    seen.add(key);
    titles.push({ title, format });
  }
  return titles;
}

export function getXaiApiKey(): string | undefined {
  return (
    process.env.XAI_API_KEY?.trim() ||
    process.env.GROK_API_KEY?.trim() ||
    undefined
  );
}

/** xAI only accepts JPEG/PNG for image understanding. */
async function toJpegDataUrl(buffer: Buffer): Promise<string> {
  const jpeg = await sharp(buffer)
    .rotate()
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();
  return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
}

function formatXaiError(error: unknown): string {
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
    return `Grok API error (${error.status}): ${detail}`;
  }
  if (error instanceof Error) return error.message;
  return "Unknown Grok API error";
}

/** Grok vision via xAI. Requires XAI_API_KEY from console.x.ai — not grok.com chat. */
export async function extractTitlesWithGrok(params: {
  buffer: Buffer;
  mimeType: string;
}): Promise<ScannedTitle[]> {
  const apiKey = getXaiApiKey();
  if (!apiKey) {
    throw new Error("XAI_API_KEY is not set");
  }

  const model = process.env.XAI_VISION_MODEL?.trim() || "grok-4.7";

  const client = new OpenAI({
    apiKey,
    baseURL: "https://api.x.ai/v1",
    timeout: 120_000,
  });

  let dataUrl: string;
  try {
    dataUrl = await toJpegDataUrl(params.buffer);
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
            {
              type: "image_url",
              image_url: { url: dataUrl, detail: "high" },
            },
            { type: "text", text: SCAN_PROMPT },
          ],
        },
      ],
    });

    return parseTitles(response.choices[0]?.message?.content ?? "[]");
  } catch (error) {
    throw new Error(formatXaiError(error));
  }
}
