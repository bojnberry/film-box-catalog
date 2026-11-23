import path from "node:path";
import { createWorker, OEM, PSM, type Worker } from "tesseract.js";
import { normalizeTitle } from "./normalize";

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
  if (!/[a-zA-Z]/.test(line)) return false;
  // Drop lines that are mostly punctuation/noise
  const letters = (line.match(/[a-zA-Z]/g) ?? []).length;
  if (letters / line.length < 0.4) return false;
  return true;
}

export function titlesFromOcrText(text: string): string[] {
  const seen = new Set<string>();
  const titles: string[] = [];

  for (const raw of text.split(/\r?\n/)) {
    const line = cleanLine(raw);
    if (!looksLikeTitle(line)) continue;

    const key = normalizeTitle(line);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    titles.push(line);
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
        // Keep logs quiet in the Next.js server
        logger: () => undefined,
        cachePath: TESSDATA_CACHE,
      });
      await worker.setParameters({
        // Sparse text works better for shelves / spines than a single dense block
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
        preserve_interword_spaces: "1",
      });
      return worker;
    })();
  }
  return globalForOcr.__movieBoxOcrWorker;
}

export async function extractTitlesFromImage(params: {
  buffer: Buffer;
  mimeType: string;
}): Promise<{ titles: string[]; engine: "tesseract" }> {
  const worker = await getWorker();
  const { data } = await worker.recognize(params.buffer);
  return {
    titles: titlesFromOcrText(data.text ?? ""),
    engine: "tesseract",
  };
}
