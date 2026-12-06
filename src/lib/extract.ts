import { extractTitlesWithOllama, isOllamaAvailable } from "./ollama";
import type { ScannedTitle } from "./scan-types";
import { extractTitlesWithGrok, getXaiApiKey } from "./vision";

export type ScanEngine = "grok" | "ollama";

const engines = {
  grok: extractTitlesWithGrok,
  ollama: extractTitlesWithOllama,
  hasGrok: () => Boolean(getXaiApiKey()),
  hasOllama: isOllamaAvailable,
};

export async function extractTitlesFromImage(
  params: { buffer: Buffer; mimeType: string },
  providers = engines,
): Promise<{ titles: ScannedTitle[]; engine: ScanEngine; warning?: string }> {
  const warnings: string[] = [];
  if (providers.hasGrok()) {
    try {
      return { titles: await providers.grok(params), engine: "grok" };
    } catch (error) {
      warnings.push(`Grok Vision failed${error instanceof Error ? `: ${error.message}` : "."}`);
    }
  }

  if (await providers.hasOllama()) {
    try {
      return {
        titles: await providers.ollama(params),
        engine: "ollama",
        warning: warnings.length ? warnings.join(" ") : undefined,
      };
    } catch (error) {
      warnings.push(`Ollama failed${error instanceof Error ? `: ${error.message}` : "."}`);
    }
  }

  throw new Error(warnings.length
    ? warnings.join(" ")
    : "No vision engine available. Configure XAI_API_KEY for Grok Vision or start Ollama with a vision model.");
}
