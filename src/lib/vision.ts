import OpenAI from "openai";
import sharp from "sharp";
import {
  applyFormatHints,
  parseMediaFormat,
  type MediaFormat,
} from "./format";
import { normalizeTitle } from "./normalize";
import type { ScannedTitle } from "./scan-types";

const DISC_RULES = `Read each physical case independently, including small print near the ends. Preserve printed season and disc identifiers in the title using "Show Name - Season 2 Disc 1", "Show Name - Season 2" or "Title - Disc 1" as appropriate. Never infer numbers from position or treat a disc count as a disc number. If a number is unclear, keep the readable title and lower confidence. Never collapse separate cases of the same season. Preserve original languages and accents. Separate adjacent spines even when colours match.`;

export const SCAN_PROMPT = `You are identifying physical movie media from a photo of boxes, cases, spines, or tapes.

Return ONLY valid JSON (no markdown) with this shape:
{
  "shelfFormat": "dvd" | "bluray" | "vhs" | "unknown",
  "titles": [{"title":"Movie Name","format":"dvd"|"bluray"|"vhs"|"unknown"}]
}

How to set format — be aggressive when packaging evidence is present:
- "bluray" if you see Blu-ray / BLU-RAY / BD / 4K Ultra HD / UHD branding, slim Blu-ray case proportions, or blue-ish spine banners typical of Blu-ray.
- "dvd" if you see DVD / DVD VIDEO logos or classic DVD case art.
- "vhs" if these are videotape shells/clamshells (much thicker/boxier than disc cases), or VHS / Video Home System labeling.
- If the whole shelf/photo is clearly one media type, set shelfFormat to that type AND set every title's format to match.
- Only use "unknown" when there is truly no packaging cue.

Title rules:\n${DISC_RULES}
- Prefer the main theatrical title (not studio names, ratings, barcodes, or the words DVD/Blu-ray/VHS themselves).
- Skip unreadable text.
- If nothing is readable, return {"shelfFormat":"unknown","titles":[]}.`;

const CLOUD_SCAN_PROMPT = `${DISC_RULES}\nIdentify the physical movies and TV releases being photographed. Read printed disc labels, front covers, case spines and VHS labels, including rotated or upside-down text.
If one disc or cover fills the frame, read its title and format directly. Ignore incidental fragments of other cases at the edges or behind it.
Look for seams, separate catalogue numbers and repeating logos even on adjacent white or similarly coloured spines. Keep separate cases distinct. For a shelf or stack, include every item in the main group in physical order, top to bottom and left to right. Keep separate copies even when titles repeat. Count a disc and its own case once. Bilingual titles on one item are one entry.
Use the text on each item, including season or part numbers. Do not borrow a title from an adjacent case. Use DVD or Blu-ray markings to determine format. If a main item's title is illegible, return UNREADABLE in its position with low confidence. Never add placeholders for incidental background fragments.
Return JSON only: {"shelfFormat":"unknown","titles":[{"title":"Movie title","format":"dvd","confidence":"high"}]}.
Confidence is high, medium, or low. Format is dvd, bluray (including 4K), vhs, or unknown. Use unknown for a mixed shelf.`;

function parseTitleItem(item: unknown, preservePositions: boolean): ScannedTitle | null {
  let title = "";
  let format: MediaFormat = "unknown";
  let confidence: ScannedTitle["confidence"];

  if (typeof item === "string") {
    title = item.trim();
  } else if (item && typeof item === "object") {
    const obj = item as { title?: unknown; format?: unknown; name?: unknown; confidence?: unknown };
    if (typeof obj.title === "string") title = obj.title.trim();
    else if (typeof obj.name === "string") title = obj.name.trim();
    format = parseMediaFormat(obj.format);
    if (obj.confidence === "high" || obj.confidence === "medium" || obj.confidence === "low") {
      confidence = obj.confidence;
    }
  }

  if (preservePositions && /^unreadable$/i.test(title)) {
    return { title: "", format, confidence: "low" };
  }
  if (!title || !normalizeTitle(title)) return null;
  return confidence ? { title, format, confidence } : { title, format };
}

function parseRows(items: unknown[], preservePositions: boolean): ScannedTitle[] {
  const titles: ScannedTitle[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const row = parseTitleItem(item, preservePositions);
    if (!row) continue;
    const key = `${normalizeTitle(row.title)}::${row.format}`;
    if (!preservePositions && seen.has(key)) continue;
    seen.add(key);
    titles.push(row);
  }
  return titles;
}

export function parseTitles(content: string, preservePositions = false): ScannedTitle[] {
  const trimmed = content.trim();

  // Prefer object wrapper with shelfFormat
  const objectMatch = trimmed.match(/\{[\s\S]*\}/);
  if (objectMatch) {
    try {
      const parsed = JSON.parse(objectMatch[0]) as {
        shelfFormat?: unknown;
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
        return applyFormatHints(parseRows(list, preservePositions), {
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

  return applyFormatHints(parseRows(parsed, preservePositions), { rawText: trimmed });
}

export function getXaiApiKey(): string | undefined {
  return (
    process.env.XAI_API_KEY?.trim() ||
    process.env.GROK_API_KEY?.trim() ||
    undefined
  );
}

/** xAI only accepts JPEG/PNG for image understanding. */
async function prepareImage(buffer: Buffer) {
  const image = sharp(buffer);
  const source = await image.metadata();
  const { data, info } = await image
    .rotate()
    .resize({ width: 1800, height: 1800, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  return {
    dataUrl: `data:image/jpeg;base64,${data.toString("base64")}`,
    metrics: {
      sourceWidth: source.width, sourceHeight: source.height,
      jpegWidth: info.width, jpegHeight: info.height, jpegBytes: data.length,
    },
  };
}

function safeCode(code: unknown) {
  return typeof code === "string" && /^[a-z_]{1,64}$/.test(code) ? code : "unspecified";
}

function accessMessage(model: string, status: number, code: unknown) {
  const prefix = "OpenAI HTTP " + status + " (" + safeCode(code) + ") for " + model + ". ";
  if (code === "model_not_found") return prefix + "Check the model name and this project's model access.";
  if (status === 403) return prefix + "Check the project's model access and the key's Chat Completions permission.";
  return prefix + "Check the model and Chat Completions endpoint. See server logs for the request ID.";
}

export function scanTimeout(value: string | undefined, fallback: number) {
  const seconds = Number(value);
  return (Number.isInteger(seconds) && seconds >= 1 && seconds <= 600 ? seconds : fallback) * 1000;
}

const GROK_TIMEOUT_MS = scanTimeout(process.env.GROK_TIMEOUT_SECONDS, 180);
const OPENAI_TIMEOUT_MS = scanTimeout(process.env.OPENAI_TIMEOUT_SECONDS, 90);

function formatXaiError(error: unknown): string {
  if (error instanceof OpenAI.APIConnectionTimeoutError) {
    return `No response from Grok within ${GROK_TIMEOUT_MS / 1000} seconds. Try again or choose a smaller crop.`;
  }
  if (error instanceof OpenAI.APIError) {
    const detail =
      typeof error.error === "object" &&
      error.error &&
      "message" in error.error &&
      typeof (error.error as { message?: unknown }).message === "string"
        ? (error.error as { message: string }).message
        : error.message;
    if (error.status == null) return "Could not connect to Grok. Check the server’s internet connection.";
    if (error.status === 429) return "Grok rate limit reached. Wait a moment before retrying.";
    if (error.status >= 500) return `Grok returned a server error (HTTP ${error.status}). Try again later.`;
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

export async function extractCloudTitles(params: {
  buffer: Buffer;
  mimeType: string;
  provider: "openai" | "grok";
}) {
  const openai = params.provider === "openai";
  const apiKey = openai ? process.env.OPENAI_API_KEY?.trim() : getXaiApiKey();
  if (!apiKey) throw new Error(openai ? "Set OPENAI_API_KEY in .env.local and restart the server." : "XAI_API_KEY is not set");
  const model = openai ? process.env.OPENAI_VISION_MODEL?.trim() || "gpt-5.4-mini" : process.env.XAI_VISION_MODEL?.trim() || "grok-4.7";
  const client = new OpenAI({
    apiKey,
    baseURL: openai ? "https://api.openai.com/v1" : "https://api.x.ai/v1",
    timeout: openai ? OPENAI_TIMEOUT_MS : GROK_TIMEOUT_MS,
    maxRetries: 0,
  });

  const scanId = crypto.randomUUID();
  const start = performance.now();
  function log(event: string, fields: Record<string, unknown>) {
    console.info("[scan:" + params.provider + "]", JSON.stringify({
      scanId, model, event, elapsedMs: Math.round(performance.now() - start), ...fields,
    }));
  }

  log("preparing", { inputBytes: params.buffer.length, mimeType: params.mimeType });
  let prepared: Awaited<ReturnType<typeof prepareImage>>;
  try {
    prepared = await prepareImage(params.buffer);
  } catch {
    log("preparation_failed", {});
    throw new Error(
      "Could not convert that image to JPEG (try a JPG or PNG).",
    );
  }

  const request = {
    model,
    ...(openai ? {
      reasoning_effort: "low" as const,
      response_format: { type: "json_object" as const },
      store: false,
    } : { temperature: 0.2 }),
    messages: [
      {
        role: "user",
        content: [
          {
            type: "image_url",
            image_url: { url: prepared.dataUrl, detail: "high" },
          },
          { type: "text", text: CLOUD_SCAN_PROMPT },
        ],
      },
    ],
  } satisfies OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming;

  log("sending", {
    ...prepared.metrics,
    payloadBytes: Buffer.byteLength(JSON.stringify(request)),
    prepareMs: Math.round(performance.now() - start),
  });
  const sent = performance.now();
  const requestMs = () => Math.round(performance.now() - sent);
  try {
    const { data, response } = await client.chat.completions.create(request).withResponse();
    log("received", {
      status: response.status, requestMs: requestMs(),
      promptTokens: data.usage?.prompt_tokens, completionTokens: data.usage?.completion_tokens,
      finishReason: data.choices[0]?.finish_reason,
    });
    const choice = data.choices[0];
    if (!choice?.message.content || choice.finish_reason !== "stop") {
      throw new Error("Incomplete scan response. Try a smaller crop.");
    }
    if (openai && !Array.isArray(JSON.parse(choice.message.content)?.titles)) {
      throw new Error("Invalid scan response.");
    }
    const titles = parseTitles(choice.message.content, true);
    const recognizedCount = titles.filter(item => item.title.trim()).length;
    log("parsed", {
      entryCount: titles.length,
      recognizedCount,
      unidentifiedCount: titles.length - recognizedCount,
    });
    const usage = data.usage;
    const rates = openai
      ? model === "gpt-5.4-mini" ? [0.75, 0.075, 4.5]
        : model === "gpt-5-mini" ? [0.25, 0.025, 2] : null
      : model === "grok-4.7" ? [2, 0.5, 6] : null;
    const cached = usage?.prompt_tokens_details?.cached_tokens ?? 0;
    const estimatedUsd = usage && rates
      ? ((usage.prompt_tokens - cached) * rates[0] + cached * rates[1] + usage.completion_tokens * rates[2]) / 1e6
      : undefined;
    return { titles, model, estimatedUsd };
  } catch (error) {
    log("failed", {
      requestMs: requestMs(),
      status: error instanceof OpenAI.APIError ? error.status ?? null : null,
      ...(openai && error instanceof OpenAI.APIError ? {
        code: safeCode(error.code), requestId: error.requestID,
      } : {}),
      errorType: error instanceof Error ? error.constructor.name : "Unknown",
    });
    if (!openai) throw new Error(formatXaiError(error));
    if (error instanceof OpenAI.APIConnectionTimeoutError) {
      throw new Error("OpenAI timed out after " + OPENAI_TIMEOUT_MS / 1000 + " seconds.");
    }
    if (error instanceof OpenAI.APIError) {
      if (error.status === 404 || error.status === 403) {
        throw new Error(accessMessage(model, error.status, error.code));
      }
      if (error.code === "insufficient_quota") throw new Error("Check your OpenAI API credit balance and project limits.");
      if (error.status === 401) throw new Error("Check OPENAI_API_KEY in .env.local.");
      throw new Error(error.status ? "OpenAI request failed (HTTP " + error.status + ")." : "Could not connect to OpenAI.");
    }
    throw new Error("Could not read the OpenAI response. Try another crop.");
  }
}
