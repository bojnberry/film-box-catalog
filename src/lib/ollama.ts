import type { ScannedTitle } from "./scan-types";
import { scanWithCaseCount } from "./vision";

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
  const images = [params.buffer.toString("base64")];

  return scanWithCaseCount(async (prompt, timeout = 120_000) => {
    const res = await fetch(`${ollamaBaseUrl()}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        messages: [
          {
            role: "user",
            content: prompt,
            images,
          },
        ],
      }),
      signal: AbortSignal.timeout(timeout),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(
        `Ollama request failed (${res.status}). Is model "${model}" installed? ${body.slice(0, 200)}`,
      );
    }

    const data = (await res.json()) as {
      message?: { content?: string };
    };
    return data.message?.content ?? "";
  });
}
