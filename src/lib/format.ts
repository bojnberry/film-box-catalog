import type { ScannedTitle } from "./scan-types";

export const MEDIA_FORMATS = ["dvd", "bluray", "vhs", "unknown"] as const;

export type MediaFormat = (typeof MEDIA_FORMATS)[number];

export const FORMAT_LABELS: Record<MediaFormat, string> = {
  dvd: "DVD",
  bluray: "Blu-ray",
  vhs: "VHS",
  unknown: "Unknown",
};

const BLURAY_RE =
  /\b(?:blu[\s-]?ray|bluray|bd[\s-]?r|bd[\s-]?video|ultra\s*hd|4k\s*uhd|uhd)\b/i;
const DVD_RE = /\b(?:dvd(?:[\s-]?video)?|digital\s*versatile)\b/i;
const VHS_RE =
  /\b(?:vhs|video\s*home\s*system|videocassette|video\s*cassette)\b/i;

export function isMediaFormat(value: unknown): value is MediaFormat {
  return (
    typeof value === "string" &&
    (MEDIA_FORMATS as readonly string[]).includes(value)
  );
}

export function parseMediaFormat(value: unknown): MediaFormat {
  if (typeof value !== "string") return "unknown";
  const v = value.trim().toLowerCase().replace(/[\s_-]+/g, "");
  if (v === "dvd") return "dvd";
  if (
    v === "bluray" ||
    v === "blu-ray" ||
    v === "bd" ||
    v === "uhd" ||
    v === "4k" ||
    v === "4kuhd" ||
    v === "ultrahd"
  ) {
    return "bluray";
  }
  if (v === "vhs" || v === "tape" || v === "videocassette") return "vhs";
  if (v === "unknown" || v === "") return "unknown";
  return "unknown";
}

/** Count packaging keywords in free text (OCR / model notes). */
export function countFormatHints(text: string): Record<MediaFormat, number> {
  const counts: Record<MediaFormat, number> = {
    dvd: 0,
    bluray: 0,
    vhs: 0,
    unknown: 0,
  };
  if (!text) return counts;

  const blurayHits = text.match(new RegExp(BLURAY_RE.source, "gi")) ?? [];
  const dvdHits = text.match(new RegExp(DVD_RE.source, "gi")) ?? [];
  const vhsHits = text.match(new RegExp(VHS_RE.source, "gi")) ?? [];
  counts.bluray = blurayHits.length;
  counts.dvd = dvdHits.length;
  counts.vhs = vhsHits.length;
  return counts;
}

/** Dominant format from keyword counts, or null if unclear. */
export function dominantFormatFromText(text: string): MediaFormat | null {
  const counts = countFormatHints(text);
  const ranked = (["bluray", "dvd", "vhs"] as const)
    .map((format) => ({ format, n: counts[format] }))
    .sort((a, b) => b.n - a.n);

  if (ranked[0].n === 0) return null;
  // Clear winner, or sole type present
  if (ranked[0].n > ranked[1].n) return ranked[0].format;
  return null;
}

/**
 * Fill unknown formats from shelf-level cues and strip format words
 * accidentally glued onto titles.
 */
export function applyFormatHints(
  titles: ScannedTitle[],
  options?: { rawText?: string; shelfFormat?: MediaFormat | null },
): ScannedTitle[] {
  const fromText = options?.rawText
    ? dominantFormatFromText(options.rawText)
    : null;
  const shelf =
    options?.shelfFormat && options.shelfFormat !== "unknown"
      ? options.shelfFormat
      : fromText;

  const knownFormats = titles
    .map((t) => t.format)
    .filter((f): f is Exclude<MediaFormat, "unknown"> => f !== "unknown");
  const uniqueKnown = [...new Set(knownFormats)];
  const majority =
    uniqueKnown.length === 1
      ? uniqueKnown[0]
      : shelf ??
        (knownFormats.length > 0
          ? ([...knownFormats].sort(
              (a, b) =>
                knownFormats.filter((f) => f === b).length -
                knownFormats.filter((f) => f === a).length,
            )[0] ?? null)
          : null);

  return titles.map((row) => {
    let { title, format } = row;

    // Title itself may include "Blu-ray" / "DVD"
    const fromTitle = dominantFormatFromText(title);
    if (fromTitle) {
      format = format === "unknown" ? fromTitle : format;
      title = title
        .replace(BLURAY_RE, " ")
        .replace(DVD_RE, " ")
        .replace(VHS_RE, " ")
        .replace(/\s+/g, " ")
        .trim();
    }

    if (format === "unknown" && majority) {
      format = majority;
    }

    return { ...row, title, format };
  });
}
