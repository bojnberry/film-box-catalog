import { extractTitlesWithOllama, isOllamaAvailable } from "./ollama";
import type { ScannedTitle } from "./scan-types";
import { extractTitlesWithGrok, getXaiApiKey } from "./vision";

export type ScanEngine = "grok" | "ollama";

export async function extractTitlesFromImage(params: {
  buffer: Buffer;
  mimeType: string;
}): Promise<{
  titles: ScannedTitle[];
  engine: ScanEngine;
  warning?: string;
}> {
  let warning: string | undefined;
  if (getXaiApiKey()) {
    try {
      const titles = await extractTitlesWithGrok(params);
      return { titles, engine: "grok" };
    } catch (error) {
      warning = error instanceof Error ? error.message : "Grok Vision failed.";
    }
  }

  if (!(await isOllamaAvailable())) {
    throw new Error(
      warning
        ? `Grok Vision failed: ${warning} Ollama is unavailable.`
        : "Scanning requires a Grok API key (XAI_API_KEY) or a running Ollama vision model.",
    );
  }

  try {
    const titles = await extractTitlesWithOllama({ buffer: params.buffer });
    return { titles, engine: "ollama", warning };
  } catch (error) {
    if (!warning) throw error;
    const detail = error instanceof Error ? error.message : "Unknown error";
    throw new Error(`Grok Vision failed: ${warning} Ollama failed: ${detail}`);
  }
}
