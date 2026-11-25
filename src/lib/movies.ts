import { and, asc, eq, inArray, like, sql } from "drizzle-orm";
import { getDb } from "./db";
import { isMediaFormat, type MediaFormat } from "./format";
import { imdbUrlFor, lookupImdbByTitle, type ImdbLookup } from "./imdb";
import { requireConfirmation } from "./confirmation";
import { findDuplicateWarnings } from "./ownership";
import { normalizeTitle } from "./normalize";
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
  title: string;
  format?: MediaFormat;
};

export type MovieListItem = Movie & {
  genres: string[];
  tags: string[];
  imdbUrl: string | null;
};

export type MovieDetail = MovieListItem;

export type ListMoviesOptions = {
  query?: string;
  format?: MediaFormat;
  genre?: string;
  tag?: string;
  watched?: boolean;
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

function genresForMovies(movieIds: number[]): Map<number, string[]> {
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

export function listMovies(options: ListMoviesOptions = {}): MovieListItem[] {
  const db = getDb();
  const q = options.query?.trim();
  const filters = [];

  if (q) {
    const pattern = `%${q.replace(/[%_]/g, "")}%`;
    filters.push(like(sql`lower(${movies.title})`, pattern.toLowerCase()));
  }
  if (options.format) {
    filters.push(eq(movies.format, options.format));
  }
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

  return attachMeta(rows);
}

export function getMovie(id: number): MovieDetail | null {
  const db = getDb();
  const row = db.select().from(movies).where(eq(movies.id, id)).get();
  if (!row) return null;
  return attachMeta([row])[0] ?? null;
}

export function listGenres(): Genre[] {
  return getDb().select().from(genres).orderBy(asc(genres.name)).all();
}

export function listTags(): Tag[] {
  return getDb().select().from(tags).orderBy(asc(tags.name)).all();
}

export async function addMovies(
  items: MovieInput[],
  source: "scan" | "manual",
  token?: unknown,
) {
  const prepared = items.flatMap((item, index) => {
    const title = item.title.trim();
    const normalizedTitle = normalizeTitle(title);
    if (!normalizedTitle) return [];
    return [{
      id: -(index + 1),
      title,
      normalizedTitle,
      format: item.format ?? "unknown" as MediaFormat,
    }];
  });
  const metadata = new Map<string, ImdbLookup | null>();
  for (const { title } of prepared) {
    if (metadata.has(title)) continue;
    try {
      metadata.set(title, await lookupImdbByTitle(title));
    } catch (error) {
      console.error("IMDb enrich failed", error);
      metadata.set(title, null);
    }
  }
  const changes = prepared.map((item) => ({
    ...item,
    imdbId: metadata.get(item.title)?.imdbId ?? null,
    year: metadata.get(item.title)?.year ?? null,
  }));

  const db = getDb();
  return db.transaction(() => {
    const warnings = findDuplicateWarnings(db.select().from(movies).all(), changes);
    const confirmation = requireConfirmation(["add", source, items, changes], token, warnings);
    if (confirmation) return { confirmation };
    const inserted = changes.map(({ title, normalizedTitle, format, imdbId, year }) => {
      const row = db.insert(movies)
        .values({ title, normalizedTitle, format, source, imdbId, year })
        .returning()
        .get();
      const genreNames = metadata.get(title)?.genres ?? [];
      if (genreNames.length) setMovieGenres(row.id, genreNames);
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

  const lookup = await lookupImdbByTitle(movie.title);
  if (!lookup) return movie;

  const db = getDb();
  db.update(movies)
    .set({
      imdbId: lookup.imdbId,
      year: lookup.year,
    })
    .where(eq(movies.id, id))
    .run();

  if (lookup.genres.length) {
    setMovieGenres(id, lookup.genres);
  }

  return getMovie(id);
}

export type MoviePatch = {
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
  if (patch.genres) {
    setMovieGenres(id, patch.genres);
  }

  return getMovie(id);
}

export function patchMovie(id: number, patch: MoviePatch, token?: unknown) {
  const db = getDb();
  return db.transaction(() => {
    const current = db.select().from(movies).where(eq(movies.id, id)).get();
    if (!current) return null;
    if (patch.format !== undefined) {
      const warnings = patch.format === current.format ? [] : findDuplicateWarnings(
        db.select().from(movies).all(),
        [{ ...current, format: patch.format }],
      );
      const confirmation = requireConfirmation(["patch", id, patch, current.format], token, warnings);
      if (confirmation) return { confirmation };
    }
    const movie = updateMovie(id, patch);
    return movie ? { movie } : null;
  }, { behavior: "immediate" });
}

export function deleteMovie(id: number): boolean {
  const db = getDb();
  const result = db.delete(movies).where(eq(movies.id, id)).run();
  return result.changes > 0;
}
