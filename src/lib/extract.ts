import { extractTitlesWithTesseract } from "./ocr";
import { extractTitlesWithVision } from "./vision";

export type ScanEngine = "vision" | "tesseract";

export async function extractTitlesFromImage(params: {
  buffer: Buffer;
  mimeType: string;
}): Promise<{ titles: string[]; engine: ScanEngine }> {
  if (process.env.OPENAI_API_KEY?.trim()) {
    const titles = await extractTitlesWithVision(params);
    return { titles, engine: "vision" };
  }

  const titles = await extractTitlesWithTesseract({ buffer: params.buffer });
  return { titles, engine: "tesseract" };
}
