import OpenAI from "openai";
import { normalizeTitle } from "./normalize";

const SCAN_PROMPT = `You are reading movie titles from a photo of physical movie boxes, DVD/Blu-ray cases, or shelf spines.
Return ONLY a JSON array of strings — each string is one movie title you can clearly read.
Rules:
- Prefer the main theatrical title (not studio names, formats like "Blu-ray", ratings, or barcodes).
- Keep titles as written on the box when possible.
- Skip unreadable or uncertain text.
- If nothing is readable, return [].
- No markdown, no commentary — JSON array only.`;

function parseTitles(content: string): string[] {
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

export async function extractTitlesWithVision(params: {
  buffer: Buffer;
  mimeType: string;
}): Promise<string[]> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY is not set");
  }

  const client = new OpenAI({ apiKey });
  const dataUrl = `data:${params.mimeType};base64,${params.buffer.toString("base64")}`;

  const response = await client.chat.completions.create({
    model: "gpt-4o-mini",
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
