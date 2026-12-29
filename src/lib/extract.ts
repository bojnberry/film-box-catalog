import { extractTitlesWithOllama, isOllamaAvailable } from "./ollama";
import type { ScannedTitle } from "./scan-types";
import { extractCloudTitles, getXaiApiKey } from "./vision";

export type ScanEngine = "openai" | "grok" | "ollama";

export async function extractTitlesFromImage(params: {
  buffer: Buffer;
  mimeType: string;
  provider?: ScanEngine | "auto";
}): Promise<{
  titles: ScannedTitle[];
  engine: ScanEngine;
  warning?: string;
  model?: string;
  estimatedUsd?: number;
}> {
  const engine = params.provider;
  if (engine === "openai" || engine === "grok") {
    return { ...await extractCloudTitles({ ...params, provider: engine }), engine };
  }
  if (engine === "ollama") {
    return { titles: await extractTitlesWithOllama(params), engine, estimatedUsd: 0 };
  }
  let warning: string | undefined;
  if (getXaiApiKey()) {
    try {
      const result = await extractCloudTitles({ ...params, provider: "grok" });
      return { ...result, engine: "grok" };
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
    return { titles, engine: "ollama", estimatedUsd: 0, warning };
  } catch (error) {
    if (!warning) throw error;
    const detail = error instanceof Error ? error.message : "Unknown error";
    throw new Error(`Grok Vision failed: ${warning} Ollama failed: ${detail}`);
  }
}
