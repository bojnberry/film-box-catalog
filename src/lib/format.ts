export const MEDIA_FORMATS = ["dvd", "bluray", "vhs", "unknown"] as const;

export type MediaFormat = (typeof MEDIA_FORMATS)[number];

export const FORMAT_LABELS: Record<MediaFormat, string> = {
  dvd: "DVD",
  bluray: "Blu-ray",
  vhs: "VHS",
  unknown: "Unknown",
};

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
  if (v === "bluray" || v === "blu-ray" || v === "bd" || v === "uhd" || v === "4k") {
    return "bluray";
  }
  if (v === "vhs" || v === "tape" || v === "videocassette") return "vhs";
  if (v === "unknown" || v === "") return "unknown";
  return "unknown";
}
