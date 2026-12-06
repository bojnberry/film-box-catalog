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

const CASE_COUNT_PROMPT = `Audit the movie cases or tapes visible in this photo.
First count physical cases from their edges and seams, including thin cases and duplicate films. Ignore gaps and dividers.
Then list one title per case in physical shelf order, top shelf first and left to right. Inspect partial lettering and artwork for a best guess on hard-to-read cases. Use an empty title if there is no credible guess. Never move the case into a different position.
Return only JSON: {"visibleCopies": <integer or null>, "titles": [{"title": "Movie Name", "format": "dvd"}]}.`;

function addUnidentifiedCopies(titles: ScannedTitle[], count: unknown): ScannedTitle[] {
  if (typeof count !== "number" || !Number.isInteger(count) || count <= titles.length || count > 250) {
    return titles;
  }
  return [
    ...titles,
    ...Array.from({ length: count - titles.length }, (): ScannedTitle => ({ title: "", format: "unknown", needsReview: true })),
  ];
}

function reconcileAudit(titles: ScannedTitle[], audit: ScannedTitle[]): ScannedTitle[] {
  // Use exact title matches as anchors. Both directions must agree so a
  // repeated title cannot silently shift an uncertain row to the wrong spine.
  const anchors = titles.flatMap((row, index) => row.title ? [{ row, index }] : []);
  if (!anchors.length) {
    return audit.length >= titles.length ? audit.map((row) => ({ ...row, needsReview: true })) : titles;
  }
  const keys = audit.map((row) => normalizeTitle(row.title.replaceAll("’", "'")));
  const positions: number[] = [];
  let previous = -1;
  for (const { row } of anchors) {
    previous = keys.indexOf(normalizeTitle(row.title.replaceAll("’", "'")), previous + 1);
    if (previous < 0) return titles;
    positions.push(previous);
  }
  let next = keys.length;
  for (let i = anchors.length - 1; i >= 0; i--) {
    if (next === 0) return titles;
    next = keys.lastIndexOf(normalizeTitle(anchors[i].row.title.replaceAll("’", "'")), next - 1);
    if (next !== positions[i]) return titles;
  }
  let previousTitle = -1;
  let previousAudit = -1;
  const merged: ScannedTitle[] = [];
  for (let i = 0; i <= anchors.length; i++) {
    const primaryIndex = anchors[i]?.index ?? titles.length;
    const auditIndex = positions[i] ?? audit.length;
    if (auditIndex - previousAudit < primaryIndex - previousTitle) return titles;
    for (const row of audit.slice(previousAudit + 1, auditIndex)) {
      merged.push({ ...row, needsReview: true });
    }
    if (anchors[i]) merged.push(anchors[i].row);
    previousTitle = primaryIndex;
    previousAudit = auditIndex;
  }
  return merged;
}

export async function scanWithCaseCount(
  request: (prompt: string, timeoutMs?: number) => Promise<string>,
): Promise<ScannedTitle[]> {
  const [recognized, audit] = await Promise.all([
    request(SCAN_PROMPT),
    request(CASE_COUNT_PROMPT, 30_000).then((content) => {
      const json = content.match(/\{[\s\S]*\}/)?.[0];
      return json ? JSON.parse(json) as { visibleCopies?: unknown; titles?: unknown } : null;
    }).catch(() => null),
  ]);
  const titles = parseTitles(recognized);
  const auditRows = Array.isArray(audit?.titles) ? parseRows(audit.titles) : [];
  const count = audit?.visibleCopies;
  const verifiedOrder = auditRows.length === count && auditRows.length <= 250;
  const merged = verifiedOrder && auditRows.length >= titles.length
    ? reconcileAudit(parseTitles(recognized, false), auditRows)
    : titles;
  return addUnidentifiedCopies(merged.length >= titles.length ? merged : titles, count);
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

export function parseTitles(content: string, includeCountShortfall = true): ScannedTitle[] {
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
        const rows = parseRows(list);
        const titles = includeCountShortfall ? addUnidentifiedCopies(rows, parsed.visibleCopies) : rows;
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
    return await scanWithCaseCount(async (prompt, timeout) => {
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
              { type: "text", text: prompt },
            ],
          },
        ],
      }, timeout ? { timeout, maxRetries: 0 } : undefined);
      return response.choices[0]?.message?.content ?? "";
    });
  } catch (error) {
    throw new Error(formatXaiError(error));
  }
}
