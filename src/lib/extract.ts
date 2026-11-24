import { extractTitlesWithOllama, isOllamaAvailable } from "./ollama";
import { extractTitlesWithTesseract } from "./ocr";
import { extractTitlesWithGrok, getXaiApiKey } from "./vision";

export type ScanEngine = "grok" | "ollama" | "tesseract";

export async function extractTitlesFromImage(params: {
  buffer: Buffer;
  mimeType: string;
}): Promise<{ titles: string[]; engine: ScanEngine; warning?: string }> {
  if (getXaiApiKey()) {
    try {
      const titles = await extractTitlesWithGrok(params);
      return { titles, engine: "grok" };
    } catch (error) {
      const warning =
        error instanceof Error ? error.message : "Grok Vision failed.";
      // Fall through to Ollama / Tesseract so the app still works
      if (await isOllamaAvailable()) {
        const titles = await extractTitlesWithOllama({ buffer: params.buffer });
        return { titles, engine: "ollama", warning };
      }
      const titles = await extractTitlesWithTesseract({ buffer: params.buffer });
      return { titles, engine: "tesseract", warning };
    }
  }

  if (await isOllamaAvailable()) {
    const titles = await extractTitlesWithOllama({ buffer: params.buffer });
    return { titles, engine: "ollama" };
  }

  const titles = await extractTitlesWithTesseract({ buffer: params.buffer });
  return { titles, engine: "tesseract" };
}
