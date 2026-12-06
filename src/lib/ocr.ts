import path from "node:path";
import sharp from "sharp";
import { createWorker, OEM, PSM, type Worker } from "tesseract.js";
import { applyFormatHints } from "./format";
import { normalizeTitle } from "./normalize";
import type { ScannedTitle } from "./scan-types";

const TESSDATA_CACHE = path.join(process.cwd(), "data", "tessdata");

const JUNK_LINE =
  /^(blu[\s-]?ray|dvd|4k|uhd|hdr|dolby|atmos|digital|copy|widescreen|fullscreen|special\s+edition|collector'?s?\s+edition|pg[\s-]?13?|nc[\s-]?17|rated|unrated|disc\s*\d+|region\s*\d+|warner|disney|universal|paramount|sony|lionsgate|mgm|fox|studio|home\s+entertainment|copyright|all\s+rights|www\.|http)/i;

const MOSTLY_DIGITS = /^[\d\s.:\-/#]+$/;

function cleanLine(line: string): string {
  return line
    .replace(/[|{}[\]\\]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function looksLikeTitle(line: string): boolean {
  if (line.length < 2 || line.length > 80) return false;
  if (MOSTLY_DIGITS.test(line)) return false;
  if (JUNK_LINE.test(line)) return false;
  // Need a real word-ish run (filters OCR debris like "J)" / "x C")
  if (!/[a-zA-Z]{3,}/.test(line)) return false;
  const letters = (line.match(/[a-zA-Z]/g) ?? []).length;
  if (letters / line.length < 0.45) return false;
  const words = line.split(/\s+/).filter(Boolean);
  const realWords = words.filter((w) => /[a-zA-Z]{2,}/.test(w));
  if (realWords.length === 0) return false;
  if (words.length >= 3 && realWords.length < Math.ceil(words.length / 2)) {
    return false;
  }
  return true;
}

export function titlesFromOcrText(text: string): ScannedTitle[] {
  const titles: ScannedTitle[] = [];

  for (const raw of text.split(/\r?\n/)) {
    const line = cleanLine(raw);
    if (!looksLikeTitle(line)) continue;

    if (!normalizeTitle(line)) continue;
    titles.push({ title: line, format: "unknown" });
  }

  return titles;
}

const globalForOcr = globalThis as unknown as {
  __movieBoxOcrWorker?: Promise<Worker>;
};

async function getWorker(): Promise<Worker> {
  if (!globalForOcr.__movieBoxOcrWorker) {
    globalForOcr.__movieBoxOcrWorker = (async () => {
      const worker = await createWorker("eng", OEM.LSTM_ONLY, {
        logger: () => undefined,
        cachePath: TESSDATA_CACHE,
      });
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
        preserve_interword_spaces: "1",
      });
      return worker;
    })();
  }
  return globalForOcr.__movieBoxOcrWorker;
}

/** Contrast / sharpen / upscale, then upright + 90° + 270° for spine text. */
async function preprocessVariants(buffer: Buffer): Promise<Buffer[]> {
  const prepared = await sharp(buffer)
    .rotate() // honor EXIF orientation
    .grayscale()
    .normalize()
    .sharpen()
    .resize({
      width: 2400,
      height: 2400,
      fit: "inside",
      withoutEnlargement: false,
    })
    .png()
    .toBuffer();

  const rotated90 = await sharp(prepared).rotate(90).png().toBuffer();
  const rotated270 = await sharp(prepared).rotate(270).png().toBuffer();
  return [prepared, rotated90, rotated270];
}

export function mergeOcrPasses(batches: ScannedTitle[][]): ScannedTitle[] {
  const maxOccurrences = new Map<string, number>();
  const titles: ScannedTitle[] = [];
  for (const batch of batches) {
    const passOccurrences = new Map<string, number>();
    for (const item of batch) {
      const key = `${normalizeTitle(item.title)}::${item.format}`;
      const count = (passOccurrences.get(key) ?? 0) + 1;
      passOccurrences.set(key, count);
      // Multiple orientations read the same photo. Keep the highest count
      // observed in one pass instead of adding repeat reads across passes.
      if (count <= (maxOccurrences.get(key) ?? 0)) continue;
      maxOccurrences.set(key, count);
      titles.push(item);
    }
  }
  return titles;
}

export async function extractTitlesWithTesseract(params: {
  buffer: Buffer;
}): Promise<ScannedTitle[]> {
  const worker = await getWorker();
  const variants = await preprocessVariants(params.buffer);
  const batches: ScannedTitle[][] = [];
  const rawChunks: string[] = [];

  for (const image of variants) {
    const { data } = await worker.recognize(image);
    const text = data.text ?? "";
    rawChunks.push(text);
    batches.push(titlesFromOcrText(text));
  }

  // Also try vertical block mode on the upright image — helps some spines
  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SINGLE_BLOCK_VERT_TEXT,
    preserve_interword_spaces: "1",
  });
  const { data: vertical } = await worker.recognize(variants[0]);
  rawChunks.push(vertical.text ?? "");
  batches.push(titlesFromOcrText(vertical.text ?? ""));

  // Restore default for the next request
  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SPARSE_TEXT,
    preserve_interword_spaces: "1",
  });

  return applyFormatHints(mergeOcrPasses(batches), {
    rawText: rawChunks.join("\n"),
  });
}
