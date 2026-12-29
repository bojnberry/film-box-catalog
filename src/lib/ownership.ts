import { physicalTitle, physicalKey } from "./normalize";
import type { MediaFormat } from "./format";

export type FilmIdentity = {
  normalizedTitle: string;
  imdbId: string | null;
  year: string | null;
};

export type Copy = FilmIdentity & {
  id: number;
  title: string;
  format: MediaFormat;
};

export type FormatCounts = Record<MediaFormat, number>;

export function matchingFilm(
  film: FilmIdentity,
  other: FilmIdentity,
): "confirmed" | "possible" | "different" {
  const a = physicalTitle(film.normalizedTitle);
  const b = physicalTitle(other.normalizedTitle);
  if (a.season !== null && b.season !== null && a.season !== b.season) return "different";
  if (a.disc !== null && b.disc !== null && a.disc !== b.disc) return "different";
  if (film.imdbId && other.imdbId) {
    if (film.imdbId === other.imdbId && (a.season !== b.season || a.disc !== b.disc)) return "possible";
    return film.imdbId === other.imdbId ? "confirmed" : "different";
  }
  if (physicalKey(film.normalizedTitle) !== physicalKey(other.normalizedTitle)) return "different";
  if (film.year && other.year) {
    return film.year === other.year ? "confirmed" : "different";
  }
  return "possible";
}

export function createOwnershipLookup(copies: Copy[]) {
  const byTitle = new Map<string, Copy[]>();
  const byImdb = new Map<string, Copy[]>();

  function add(index: Map<string, Copy[]>, key: string, copy: Copy) {
    const bucket = index.get(key);
    if (bucket) bucket.push(copy);
    else index.set(key, [copy]);
  }

  for (const copy of copies) {
    add(byTitle, physicalKey(copy.normalizedTitle), copy);
    if (copy.imdbId) add(byImdb, copy.imdbId, copy);
  }

  return (film: FilmIdentity, ownId?: number) => {
    const candidates = new Set([
      ...(byTitle.get(physicalKey(film.normalizedTitle)) ?? []),
      ...(film.imdbId ? byImdb.get(film.imdbId) ?? [] : []),
    ]);
    // Year-only records can match more than one known identity. Keep that
    // association ambiguous even when evaluating from the IMDb record's side.
    function hasConflictingIds(identity: FilmIdentity) {
      if (identity.imdbId || !identity.year) return false;
      const ids = new Set(
        (byTitle.get(physicalKey(identity.normalizedTitle)) ?? [])
          .filter((copy) => copy.year === identity.year && copy.imdbId)
          .map((copy) => copy.imdbId),
      );
      return ids.size > 1;
    }

    const ambiguous = hasConflictingIds(film);
    const confirmed: FormatCounts = { dvd: 0, bluray: 0, vhs: 0, unknown: 0 };
    const possible = { ...confirmed };
    for (const copy of candidates) {
      if (copy.id === ownId) {
        confirmed[copy.format]++;
        continue;
      }
      const match = matchingFilm(film, copy);
      if (match === "different") continue;
      if (match === "possible" || ambiguous || hasConflictingIds(copy)) {
        possible[copy.format]++;
      } else {
        confirmed[copy.format]++;
      }
    }
    return { confirmed, possible };
  };
}

export type DuplicateWarning = {
  title: string;
  format: MediaFormat;
  confirmed: FormatCounts;
  possible: FormatCounts;
  additionalCopies: number;
};

export function findDuplicateWarnings(existing: Copy[], changes: Copy[]) {
  const changedIds = new Set(changes.map((copy) => copy.id));
  const getCurrentOwnership = createOwnershipLookup(existing);
  const getFinalOwnership = createOwnershipLookup([
    ...existing.filter((copy) => !changedIds.has(copy.id)),
    ...changes,
  ]);
  const warnings = new Map<string, DuplicateWarning>();

  for (const copy of changes) {
    const final = getFinalOwnership(copy);
    const finalCount = final.confirmed[copy.format] + final.possible[copy.format];
    if (finalCount <= 1) continue;

    const ownership = getCurrentOwnership(copy);
    const key = JSON.stringify([copy.title, copy.imdbId, copy.year, copy.format]);
    const previous = warnings.get(key);
    if (previous) {
      previous.additionalCopies++;
    } else {
      warnings.set(key, {
        title: copy.title,
        format: copy.format,
        ...ownership,
        additionalCopies: 1,
      });
    }
  }
  return [...warnings.values()];
}
