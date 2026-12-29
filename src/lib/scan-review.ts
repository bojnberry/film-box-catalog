import { FORMAT_LABELS, MEDIA_FORMATS } from "./format";
import { normalizeTitle } from "./normalize";
import { createOwnershipLookup, type Copy, type FormatCounts } from "./ownership";
import type { ScannedTitle } from "./scan-types";
import { serializeCsv } from "./csv";

export const REVIEW_LABELS = {
  unowned: "No match found",
  same: "Owned in this format",
  other: "Owned in another format",
  possible: "Possible match",
  unknown: "Format uncertain",
  incomplete: "Title needed",
} as const;

export type ScanComparison = {
  status: keyof typeof REVIEW_LABELS;
  confirmed: FormatCounts;
  possible: FormatCounts;
  canAcceptUnowned: boolean;
  canAcceptMissingFormat: boolean;
};

export function compareScan(candidates: (ScannedTitle & { imdbId?: string | null })[], copies: Copy[]): ScanComparison[] {
  const ownership = createOwnershipLookup(copies.map((copy) => {
    const identity = scanIdentity(copy.title);
    return { ...copy, normalizedTitle: identity.normalizedTitle, year: copy.year ?? identity.year };
  }));

  return candidates.map(({ title, format, imdbId }) => {
    const identity = { ...scanIdentity(title), imdbId: imdbId ?? null };
    const { confirmed, possible } = ownership(identity);
    const hasConfirmed = Object.values(confirmed).some(Boolean);
    const hasPossible = Object.values(possible).some(Boolean);
    const status = !identity.normalizedTitle ? "incomplete"
      : format !== "unknown" && confirmed[format] ? "same"
      : hasPossible ? "possible"
      : hasConfirmed ? (format === "unknown" || confirmed.unknown ? "unknown" : "other")
      : "unowned";

    return {
      status, confirmed, possible,
      canAcceptUnowned: status === "unowned",
      canAcceptMissingFormat: (status === "unowned" || status === "other") && format !== "unknown",
    };
  });
}

function scanIdentity(title: string) {
  const suffix = title.match(/\s*\(((?:18|19|20)\d{2})\)\s*$/);
  return {
    normalizedTitle: normalizeTitle(suffix ? title.slice(0, suffix.index) : title),
    year: suffix?.[1] ?? null,
    imdbId: null,
  };
}

export function scanReviewCsv(rows: (ScannedTitle & { accepted: boolean; comparison: ScanComparison })[]) {
  return serializeCsv(
    ["Title", "Detected format", "Ownership", "Accepted",
      ...MEDIA_FORMATS.map((format) => `Owned: ${FORMAT_LABELS[format]}`),
      ...MEDIA_FORMATS.map((format) => `Possible: ${FORMAT_LABELS[format]}`)],
    rows.map(({ title, format, accepted, comparison }) => [
      title, FORMAT_LABELS[format], REVIEW_LABELS[comparison.status], accepted ? "Yes" : "No",
      ...MEDIA_FORMATS.map((value) => comparison.confirmed[value]),
      ...MEDIA_FORMATS.map((value) => comparison.possible[value]),
    ]),
  );
}
