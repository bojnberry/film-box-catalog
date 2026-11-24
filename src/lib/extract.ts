import { extractTitlesWithOllama, isOllamaAvailable } from "./ollama";
import { extractTitlesWithTesseract } from "./ocr";
import { extractTitlesWithGrok, getXaiApiKey } from "./vision";

export type ScanEngine = "grok" | "ollama" | "tesseract";

export async function extractTitlesFromImage(params: {
  buffer: Buffer;
  mimeType: string;
}): Promise<{ titles: string[]; engine: ScanEngine }> {
  if (getXaiApiKey()) {
    const titles = await extractTitlesWithGrok(params);
    return { titles, engine: "grok" };
  }

  if (await isOllamaAvailable()) {
    const titles = await extractTitlesWithOllama({ buffer: params.buffer });
    return { titles, engine: "ollama" };
  }

  const titles = await extractTitlesWithTesseract({ buffer: params.buffer });
  return { titles, engine: "tesseract" };
}
