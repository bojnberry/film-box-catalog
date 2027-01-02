import { and, asc, eq, inArray, like, or, sql } from "drizzle-orm";
import type { BulkAction } from "./bulk-actions";
import type { Disposition } from "./disposition";

import { getDb } from "./db";
import { saveCredits } from "./credits";
import { EDITION_FIELDS, type EditionDetails } from "./edition";
import { FORMAT_LABELS, isMediaFormat, type MediaFormat } from "./format";
import { OmdbUnavailable, AmbiguousTitle, imdbUrlFor, lookupImdbById, lookupImdbByTitle, parseImdbTitleReference, type ImdbLookup } from "./imdb";
import { requireConfirmation } from "./confirmation";
import { createOwnershipLookup, findDuplicateWarnings, type FormatCounts } from "./ownership";
import type { LibraryCsvCopy } from "./library-csv";
import type { OwnershipFilter, SortDirection, SortField } from "./library-options";
import { normalizeTitle, physicalTitle } from "./normalize";
import {
  genres,
  movieGenres,
  movies,
  movieTags,
  tags,
  type Genre,
  type Movie,
  type Tag,
} from "./schema";

export type MovieInput = {
  imdbId?: string | null;
  title: string;
  format?: MediaFormat;
};

export type MovieListItem = Movie & {
  genres: string[];
  tags: string[];
  imdbUrl: string | null;
};

export type MovieDetail = MovieListItem & { companions?: { id: number; title: string }[] };

export type LibraryMovie = MovieListItem & {
  ownership: { confirmed: FormatCounts; possible: FormatCounts };
};

export type ListMoviesOptions = {
  query?: string;
  format?: MediaFormat;
  genre?: string;
  tag?: string;
  watched?: boolean;
  sort?: SortField;
  direction?: SortDirection;
  ownership?: OwnershipFilter;
  disposition?: Disposition;
};

function normalizeLabel(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function ensureGenreIds(names: string[]): number[] {
  const db = getDb();
  const ids: number[] = [];
  for (const raw of names) {
    const name = raw.trim();
    if (!name) continue;
    const normalizedName = normalizeLabel(name);
    const existing = db
      .select()
      .from(genres)
      .where(eq(genres.normalizedName, normalizedName))
      .get();
    if (existing) {
      ids.push(existing.id);
      continue;
    }
    const created = db
      .insert(genres)
      .values({ name, normalizedName })
      .returning()
      .get();
    ids.push(created.id);
  }
  return ids;
}

function ensureTagIds(names: string[]): number[] {
  const db = getDb();
  const ids: number[] = [];
  for (const raw of names) {
    const name = raw.trim();
    if (!name) continue;
    const normalizedName = normalizeLabel(name);
    const existing = db
      .select()
      .from(tags)
      .where(eq(tags.normalizedName, normalizedName))
      .get();
    if (existing) {
      ids.push(existing.id);
      continue;
    }
    const created = db
      .insert(tags)
      .values({ name, normalizedName })
      .returning()
      .get();
    ids.push(created.id);
  }
  return ids;
}

export function setMovieGenres(movieId: number, genreNames: string[]): void {
  const db = getDb();
  db.delete(movieGenres).where(eq(movieGenres.movieId, movieId)).run();
  const ids = ensureGenreIds(genreNames);
  for (const genreId of ids) {
    db.insert(movieGenres)
      .values({ movieId, genreId })
      .onConflictDoNothing()
      .run();
  }
}

export function setMovieTags(movieId: number, tagNames: string[]): void {
  const db = getDb();
  db.delete(movieTags).where(eq(movieTags.movieId, movieId)).run();
  const ids = ensureTagIds(tagNames);
  for (const tagId of ids) {
    db.insert(movieTags).values({ movieId, tagId }).onConflictDoNothing().run();
  }
}

export function genresForMovies(movieIds: number[]): Map<number, string[]> {
  const map = new Map<number, string[]>();
  if (!movieIds.length) return map;
  const db = getDb();
  const rows = db
    .select({
      movieId: movieGenres.movieId,
      name: genres.name,
    })
    .from(movieGenres)
    .innerJoin(genres, eq(movieGenres.genreId, genres.id))
    .where(inArray(movieGenres.movieId, movieIds))
    .orderBy(asc(genres.name))
    .all();
  for (const row of rows) {
    const list = map.get(row.movieId) ?? [];
    list.push(row.name);
    map.set(row.movieId, list);
  }
  return map;
}

function tagsForMovies(movieIds: number[]): Map<number, string[]> {
  const map = new Map<number, string[]>();
  if (!movieIds.length) return map;
  const db = getDb();
  const rows = db
    .select({
      movieId: movieTags.movieId,
      name: tags.name,
    })
    .from(movieTags)
    .innerJoin(tags, eq(movieTags.tagId, tags.id))
    .where(inArray(movieTags.movieId, movieIds))
    .orderBy(asc(tags.name))
    .all();
  for (const row of rows) {
    const list = map.get(row.movieId) ?? [];
    list.push(row.name);
    map.set(row.movieId, list);
  }
  return map;
}

function attachMeta(rows: Movie[]): MovieListItem[] {
  const ids = rows.map((r) => r.id);
  const genreMap = genresForMovies(ids);
  const tagMap = tagsForMovies(ids);
  return rows.map((row) => ({
    ...row,
    genres: genreMap.get(row.id) ?? [],
    tags: tagMap.get(row.id) ?? [],
    imdbUrl: row.imdbId ? imdbUrlFor(row.imdbId) : null,
  }));
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareMovies(a: MovieListItem, b: MovieListItem, options: ListMoviesOptions) {
  const direction = options.direction === "desc" ? -1 : 1;
  let order = 0;
  switch (options.sort ?? "title") {
    case "title":
      order = compareText(a.title, b.title);
      break;
    case "format":
      order = compareText(FORMAT_LABELS[a.format], FORMAT_LABELS[b.format]);
      break;
    case "watched":
      order = Number(a.watched) - Number(b.watched);
      break;
    case "added":
      order = a.createdAt.getTime() - b.createdAt.getTime();
      break;
    case "year":
    case "genre": {
      const byYear = options.sort === "year";
      const left = byYear ? a.year?.match(/^\d{4}/)?.[0] : a.genres[0];
      const right = byYear ? b.year?.match(/^\d{4}/)?.[0] : b.genres[0];
      if (Boolean(left) !== Boolean(right)) return left ? -1 : 1;
      order = compareText(left ?? "", right ?? "");
      break;
    }
  }
  return direction * order || compareText(a.title, b.title) ||
    compareText(a.format, b.format) || a.id - b.id;
}

export function listMovies(options: ListMoviesOptions = {}): LibraryMovie[] {
  const db = getDb();
  const q = options.query?.trim();
  const filters = [];

  if (q) {
    const pattern = `%${q.replace(/[%_]/g, "")}%`;
    const columns = [movies.title, ...EDITION_FIELDS.map(([key]) => movies[key])];
    filters.push(or(...columns.map((column) => like(sql`lower(${column})`, pattern.toLowerCase()))));
  }
  if (options.format) {
    filters.push(eq(movies.format, options.format));
  }
  if (options.disposition) filters.push(eq(movies.disposition, options.disposition));
  if (typeof options.watched === "boolean") {
    filters.push(eq(movies.watched, options.watched));
  }
  if (options.genre?.trim()) {
    const genreName = normalizeLabel(options.genre);
    filters.push(
      sql`${movies.id} IN (
        SELECT mg.movie_id FROM movie_genres mg
        INNER JOIN genres g ON g.id = mg.genre_id
        WHERE g.normalized_name = ${genreName}
      )`,
    );
  }
  if (options.tag?.trim()) {
    const tagName = normalizeLabel(options.tag);
    filters.push(
      sql`${movies.id} IN (
        SELECT mt.movie_id FROM movie_tags mt
        INNER JOIN tags t ON t.id = mt.tag_id
        WHERE t.normalized_name = ${tagName}
      )`,
    );
  }

  const where = filters.length === 0 ? undefined : and(...filters);
  const rows = db
    .select()
    .from(movies)
    .where(where)
    .orderBy(asc(movies.title), asc(movies.format))
    .all();

  const getOwnership = createOwnershipLookup(where ? db.select().from(movies).all() : rows);
  return attachMeta(rows).map((row) => ({
    ...row,
    ownership: getOwnership(row, row.id),
  })).filter(({ format, ownership }) => {
    const { confirmed, possible } = ownership;
    if (options.ownership === "same-format") {
      return confirmed[format] > 1 || possible[format] > 0;
    }
    if (options.ownership === "multiple-formats") {
      return [confirmed.dvd, confirmed.bluray, confirmed.vhs].filter(Boolean).length > 1;
    }
    return true;
  }).sort((a, b) => compareMovies(a, b, options));
}

export function getMovie(id: number): MovieDetail | null {
  const db = getDb();
  const row = db.select().from(movies).where(eq(movies.id, id)).get();
  if (!row) return null;
  const detail = attachMeta([row])[0];
  if (!detail) return null;
  if (!row.caseId) return detail;
  const companions = db.select({ id: movies.id, title: movies.title }).from(movies)
    .where(eq(movies.caseId, row.caseId)).all().filter(other => other.id !== id);
  return { ...detail, companions };
}

export function listGenres(): Genre[] {
  return getDb().select().from(genres).orderBy(asc(genres.name)).all();
}

export function listTags(): Tag[] {
  return getDb().select().from(tags).orderBy(asc(tags.name)).all();
}

export function restoreLibraryCopies(copies: LibraryCsvCopy[]) {
  const db = getDb();
  return db.transaction(() => {
    const usedIds = new Set(db.select({ id: movies.id }).from(movies).all().map(({ id }) => id));
    // Reserve incoming IDs before generating replacements for collisions.
    const ordered = [
      ...copies.filter(({ id }) => !usedIds.has(id)),
      ...copies.filter(({ id }) => usedIds.has(id)),
    ];
    const groups = new Map<string, string>();
    for (const { id, genres, tags, ...copy } of ordered) {
      if (copy.caseId) {
        if (!groups.has(copy.caseId)) groups.set(copy.caseId, crypto.randomUUID());
        copy.caseId = groups.get(copy.caseId)!;
      }
      const row = db.insert(movies).values({
        ...copy, id: usedIds.has(id) ? undefined : id,
      }).returning({ id: movies.id }).get();
      if (genres.length) setMovieGenres(row.id, genres);
      if (tags.length) setMovieTags(row.id, tags);
    }
    return copies.length;
  }, { behavior: "immediate" });
}

export async function addMovies(
  items: MovieInput[],
  source: "scan" | "manual",
  token?: unknown,
  split?: { shared: boolean; existingId?: number; expectedTitle: string },
  keepSelectedIds = false,
) {
  const prepared = items.flatMap((item, index) => {
    const title = item.title.trim();
    const normalizedTitle = normalizeTitle(title);
    if (!normalizedTitle) return [];
    return [{
      id: -(index + 1),
      lookupKey: item.imdbId === undefined ? "title:" + physicalTitle(title).base : "id:" + (item.imdbId ?? ""),
      selectedId: item.imdbId,
      title,
      normalizedTitle,
      format: item.format ?? "unknown" as MediaFormat,
    }];
  });
  const metadata = new Map<string, ImdbLookup | null>();
  const ambiguousKeys = new Set<string>();
  const unresolved = new Set<string>();
  for (const { title, lookupKey, selectedId } of prepared) {
    if (metadata.has(lookupKey)) {
      if (ambiguousKeys.has(lookupKey)) unresolved.add(title);
      continue;
    }
    if (keepSelectedIds) {
      if (!selectedId || parseImdbTitleReference(selectedId) !== selectedId) throw new Error("Invalid IMDb selection");
      metadata.set(lookupKey, null);
      continue;
    }
    if (selectedId !== undefined) {
      const lookup = selectedId ? await lookupImdbById(selectedId) : null;
      if (selectedId && !lookup) throw new Error("Invalid IMDb selection");
      metadata.set(lookupKey, lookup);
      continue;
    }
    try {
      metadata.set(lookupKey, await lookupImdbByTitle(physicalTitle(title).base, source === "scan" && !split));
    } catch (error) {
      if (error instanceof OmdbUnavailable && source === "scan" && !split) throw error;
      if (error instanceof AmbiguousTitle) { ambiguousKeys.add(lookupKey); unresolved.add(title); }
      metadata.set(lookupKey, null);
    }
  }
  if (unresolved.size) throw new AmbiguousTitle([...unresolved]);
  const changes = prepared.map((item) => ({
    ...item,
    imdbId: keepSelectedIds ? item.selectedId ?? null : metadata.get(item.lookupKey)?.imdbId ?? null,
    year: metadata.get(item.lookupKey)?.year ?? null,
  }));

  const db = getDb();
  return db.transaction(() => {
    const original = split?.existingId ? getMovie(split.existingId) : null;
    if (split && (changes.length < 2 || changes.length !== items.length ||
      (split.existingId && (!original || original.caseId || original.title !== split.expectedTitle ||
        original.format !== changes[0].format)))) {
      throw new Error("Stale or invalid split");
    }
    const existing = db.select().from(movies).all().filter(row => row.id !== original?.id);
    const warnings = findDuplicateWarnings(existing, changes);
    const confirmation = requireConfirmation(["add", source, items, changes, split, keepSelectedIds], token, warnings);
    if (confirmation) return { confirmation };
    const caseId = split?.shared ? crypto.randomUUID() : null;
    const edition = original && caseId
      ? Object.fromEntries(EDITION_FIELDS.map(([key]) => [key, original[key]])) : {};
    const inserted = changes.map(({ title, normalizedTitle, format, imdbId, year, lookupKey }, index) => {
      const fields = { title, normalizedTitle, format, source: original?.source ?? source, imdbId, year, caseId };
      const row = original && index === 0
        ? db.update(movies).set(fields).where(eq(movies.id, original.id)).returning().get()
        : db.insert(movies).values({ ...fields, ...edition, disposition: caseId ? original?.disposition : undefined, createdAt: original?.createdAt }).returning().get();
      if (!row) throw new Error("Movie no longer exists");

      const lookup = metadata.get(lookupKey);
      if (lookup) saveCredits(lookup);
      const genreNames = lookup?.genres ?? [];
      if (genreNames.length || (original && index === 0)) setMovieGenres(row.id, genreNames);
      return row;
    });
    const skipped = items.filter((item) => !normalizeTitle(item.title)).map((item) => item.title);
    return { inserted: attachMeta(inserted), skipped };
  }, { behavior: "immediate" });
}

export async function enrichMovieFromImdb(
  id: number,
): Promise<MovieDetail | null> {
  const movie = getMovie(id);
  if (!movie) return null;
  if (movie.imdbId && movie.genres.length > 0) return movie;

  const lookup = movie.imdbId
    ? await lookupImdbById(movie.imdbId)
    : await lookupImdbByTitle(movie.title);
  const current = getMovie(id);
  if (!current || !lookup || current.imdbId !== movie.imdbId || current.title !== movie.title) {
    return current;
  }

  const db = getDb();
  db.update(movies)
    .set({
      imdbId: lookup.imdbId,
      year: current.year ?? lookup.year,
    })
    .where(eq(movies.id, id))
    .run();

  saveCredits(lookup);
  if (!current.genres.length && lookup.genres.length) {
    setMovieGenres(id, lookup.genres);
  }

  return getMovie(id);
}

export type MoviePatch = Partial<EditionDetails> & {
  disposition?: Disposition;
  imdbId?: string;
  title?: string;
  format?: MediaFormat;
  watched?: boolean;
  watchedAt?: string | null;
  tags?: string[];
  genres?: string[];
};

export function updateMovie(
  id: number,
  patch: MoviePatch,
): MovieDetail | null {
  const db = getDb();
  const current = db.select().from(movies).where(eq(movies.id, id)).get();
  if (!current) return null;

  const updates: Partial<Movie> = {};
  if (patch.disposition !== undefined) updates.disposition = patch.disposition;

  for (const [key] of EDITION_FIELDS) {
    const value = patch[key];
    if (value !== undefined) updates[key] = value?.trim() || null;
  }

  if (patch.imdbId !== undefined) {
    const imdbId = parseImdbTitleReference(patch.imdbId);
    if (!imdbId) return null;
    updates.imdbId = imdbId;
    if (imdbId !== current.imdbId) updates.year = null;
  }

  if (patch.title !== undefined) {
    const title = patch.title.trim();
    const normalizedTitle = normalizeTitle(title);
    if (!normalizedTitle) return null;
    updates.title = title;
    updates.normalizedTitle = normalizedTitle;
  }

  if (patch.format !== undefined) {
    if (!isMediaFormat(patch.format)) return null;
    updates.format = patch.format;
  }

  if (patch.watched !== undefined) {
    updates.watched = patch.watched;
    if (!patch.watched) {
      updates.watchedAt = null;
    } else if (patch.watchedAt === undefined && !current.watchedAt) {
      updates.watchedAt = new Date();
    }
  }

  if (patch.watchedAt !== undefined) {
    if (patch.watchedAt === null || patch.watchedAt === "") {
      updates.watchedAt = null;
    } else {
      const date = new Date(patch.watchedAt);
      if (Number.isNaN(date.getTime())) return null;
      updates.watchedAt = date;
      updates.watched = true;
    }
  }

  if (Object.keys(updates).length) {
    try {
      db.update(movies).set(updates).where(eq(movies.id, id)).run();
    } catch {
      return null;
    }
  }

  if (patch.tags) {
    setMovieTags(id, patch.tags);
  }
  if (updates.imdbId && updates.imdbId !== current.imdbId && !patch.genres) setMovieGenres(id, []);
  if (patch.genres) {
    setMovieGenres(id, patch.genres);
  }

  return getMovie(id);
}

export function patchMovie(id: number, patch: MoviePatch, token?: unknown, refresh?: ImdbLookup) {
  const db = getDb();
  return db.transaction(() => {
    const current = db.select().from(movies).where(eq(movies.id, id)).get();
    if (!current) return null;
    if (patch.format !== undefined) {
      const warnings = patch.format === current.format ? [] : findDuplicateWarnings(
        db.select().from(movies).all(),
        (current.caseId ? db.select().from(movies).where(eq(movies.caseId, current.caseId)).all() : [current])
          .map(row => ({ ...row, format: patch.format! })),
      );
      const confirmation = requireConfirmation(["patch", id, patch, current.format], token, warnings);
      if (confirmation) return { confirmation };
    }
    if (refresh && refresh.imdbId !== patch.imdbId) return null;
    const movie = updateMovie(id, patch);
    if (movie && refresh) {
      db.update(movies).set({ year: refresh.year }).where(eq(movies.id, id)).run();
      setMovieGenres(id, refresh.genres);
      saveCredits(refresh);
      return { movie: getMovie(id)! };
    }
    return movie ? { movie } : null;
  }, { behavior: "immediate" });
}

export function deleteMovie(id: number): boolean {
  const db = getDb();
  const result = db.delete(movies).where(eq(movies.id, id)).run();
  return result.changes > 0;
}

export function modifyMovies(ids: number[], action: BulkAction, token?: unknown) {
  const db = getDb();
  return db.transaction(() => {
    const orderedIds = [...ids].sort((a, b) => a - b);
    const selected = orderedIds.map((id) => db.select().from(movies).where(eq(movies.id, id)).get());
    if (selected.some((movie) => !movie)) return { missing: true };
    const copies = selected.filter((movie): movie is Movie => Boolean(movie));

    if (action.type === "change-format" || action.type === "change-disposition") {
      const groups = copies.flatMap(row => row.caseId ? [row.caseId] : []);
      if (groups.length) {
        for (const row of db.select().from(movies).where(inArray(movies.caseId, groups)).all()) {
          if (!orderedIds.includes(row.id)) copies.push(row);
        }
      }
    }
    if (action.type === "change-format" || action.type === "delete") {
      const changes = action.type === "change-format"
        ? copies.filter((copy) => copy.format !== action.format)
          .map((copy) => ({ ...copy, format: action.format }))
        : [];
      const warnings = changes.length
        ? findDuplicateWarnings(db.select().from(movies).all(), changes)
        : [];
      const confirmation = requireConfirmation(
        ["bulk", orderedIds, action, copies.map((movie) => movie.format)],
        token,
        warnings,
        action.type === "delete" ? copies.length : undefined,
      );
      if (confirmation) return { confirmation };
    }

    switch (action.type) {
      case "mark-watched":
      case "mark-unwatched": {
        const watched = action.type === "mark-watched";
        const today = new Date(new Date().toISOString().slice(0, 10));
        for (const movie of copies) {
          db.update(movies).set({
            watched,
            watchedAt: watched ? movie.watchedAt ?? today : null,
          }).where(eq(movies.id, movie.id)).run();
        }
        break;
      }
      case "change-disposition":
        for (const movie of copies) {
          if (movie.disposition !== action.disposition) {
            db.update(movies).set({ disposition: action.disposition })
              .where(eq(movies.id, movie.id)).run();
          }
        }
        break;
      case "change-format":
        for (const movie of copies) {
          if (movie.format !== action.format) {
            db.update(movies).set({ format: action.format })
              .where(eq(movies.id, movie.id)).run();
          }
        }
        break;
      case "delete":
        for (const id of orderedIds) deleteMovie(id);
        break;
      case "add-tags":
        for (const tagId of new Set(ensureTagIds(action.names))) {
          for (const movieId of orderedIds) {
            db.insert(movieTags).values({ movieId, tagId }).onConflictDoNothing().run();
          }
        }
        break;
      case "add-genres":
        for (const genreId of new Set(ensureGenreIds(action.names))) {
          for (const movieId of orderedIds) {
            db.insert(movieGenres).values({ movieId, genreId }).onConflictDoNothing().run();
          }
        }
        break;
      case "remove-tags":
        for (const name of new Set(action.names.map(normalizeLabel))) {
          const tag = db.select().from(tags).where(eq(tags.normalizedName, name)).get();
          if (!tag) continue;
          for (const movieId of orderedIds) {
            db.delete(movieTags).where(and(eq(movieTags.movieId, movieId), eq(movieTags.tagId, tag.id))).run();
          }
        }
        break;
      case "remove-genres":
        for (const name of new Set(action.names.map(normalizeLabel))) {
          const genre = db.select().from(genres).where(eq(genres.normalizedName, name)).get();
          if (!genre) continue;
          for (const movieId of orderedIds) {
            db.delete(movieGenres).where(and(eq(movieGenres.movieId, movieId), eq(movieGenres.genreId, genre.id))).run();
          }
        }
        break;
    }

    return { affectedCount: copies.length };
  }, { behavior: "immediate" });
}
