import OpenAI from "openai";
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

/** Grok vision via xAI (OpenAI-compatible). Requires XAI_API_KEY from console.x.ai — not your Grok chat login. */
export async function extractTitlesWithGrok(params: {
  buffer: Buffer;
  mimeType: string;
}): Promise<string[]> {
  const apiKey = getXaiApiKey();
  if (!apiKey) {
    throw new Error("XAI_API_KEY is not set");
  }

  const model =
    process.env.XAI_VISION_MODEL?.trim() || "grok-2-vision-1212";

  const client = new OpenAI({
    apiKey,
    baseURL: "https://api.x.ai/v1",
  });
  const dataUrl = `data:${params.mimeType};base64,${params.buffer.toString("base64")}`;

  const response = await client.chat.completions.create({
    model,
    temperature: 0,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: SCAN_PROMPT },
          {
            type: "image_url",
            image_url: { url: dataUrl, detail: "high" },
          },
        ],
      },
    ],
  });

  return parseTitles(response.choices[0]?.message?.content ?? "[]");
}
