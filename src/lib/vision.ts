import OpenAI from "openai";
import sharp from "sharp";
import { normalizeTitle } from "./normalize";

export const SCAN_PROMPT = `You are reading movie titles from a photo of physical movie boxes, DVD/Blu-ray cases, or shelf spines.
Return ONLY a JSON array of strings — each string is one movie title you can clearly read.
Rules:
- Prefer the main theatrical title (not studio names, formats like "Blu-ray", ratings, or barcodes).
- Keep titles as written on the box when possible.
- Skip unreadable or uncertain text.
- If nothing is readable, return [].
- No markdown, no commentary — JSON array only.`;

export function parseTitles(content: string): string[] {
  const trimmed = content.trim();
  const jsonMatch = trimmed.match(/\[[\s\S]*\]/);
  if (!jsonMatch) return [];

  const parsed = JSON.parse(jsonMatch[0]) as unknown;
  if (!Array.isArray(parsed)) return [];

  const seen = new Set<string>();
  const titles: string[] = [];
  for (const item of parsed) {
    if (typeof item !== "string") continue;
    const title = item.trim();
    if (!title) continue;
    const key = normalizeTitle(title);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    titles.push(title);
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
}): Promise<string[]> {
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
