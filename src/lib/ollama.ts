import type { ScannedTitle } from "./scan-types";
import { parseTitles, SCAN_PROMPT, toVisionJpeg } from "./vision";

function ollamaBaseUrl(): string {
  return (
    process.env.OLLAMA_BASE_URL?.trim().replace(/\/$/, "") ||
    "http://127.0.0.1:11434"
  );
}

export function getOllamaModel(): string {
  return process.env.OLLAMA_VISION_MODEL?.trim() || "llava";
}

/** Returns true if a local Ollama daemon answers /api/tags. */
export async function isOllamaAvailable(): Promise<boolean> {
  try {
    const res = await fetch(`${ollamaBaseUrl()}/api/tags`, {
      signal: AbortSignal.timeout(1500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Free local vision via Ollama (e.g. `ollama pull llava`). */
export async function extractTitlesWithOllama(params: {
  buffer: Buffer;
}): Promise<ScannedTitle[]> {
  const model = getOllamaModel();
  const jpeg = await toVisionJpeg(params.buffer);
  const images = [jpeg.toString("base64")];

  const res = await fetch(`${ollamaBaseUrl()}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      stream: false,
      options: { temperature: 0 },
      messages: [
        {
          role: "user",
          content: `${SCAN_PROMPT}

For this scan, only enter a title if some lettering on that specific case supports it. Artwork alone is not enough. Leave the title empty rather than substituting a similar movie or guessing from neighboring cases.`,
          images,
        },
      ],
    }),
    signal: AbortSignal.timeout(45_000),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    if (res.status === 404 && /model .*not found/i.test(body)) {
      throw new Error(`Model "${model}" is missing. Restore it with ollama pull ${model}.`);
    }
    throw new Error(
      `Ollama request failed (${res.status}). Is model "${model}" installed? ${body.slice(0, 200)}`,
    );
  }

  const data = (await res.json()) as {
    message?: { content?: string };
  };
  return parseTitles(data.message?.content ?? "").map((row) => ({ ...row, needsReview: true }));
}
