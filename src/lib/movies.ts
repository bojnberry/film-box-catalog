import { and, asc, eq, like, sql } from "drizzle-orm";
import { getDb } from "./db";
import { isMediaFormat, type MediaFormat } from "./format";
import { normalizeTitle } from "./normalize";
import { movies, type Movie } from "./schema";

export type MovieInput = {
  title: string;
  format?: MediaFormat;
};

export function listMovies(query?: string, format?: MediaFormat): Movie[] {
  const db = getDb();
  const q = query?.trim();

  const filters = [];
  if (q) {
    const pattern = `%${q.replace(/[%_]/g, "")}%`;
    filters.push(like(sql`lower(${movies.title})`, pattern.toLowerCase()));
  }
  if (format && format !== "unknown") {
    filters.push(eq(movies.format, format));
  }

  const where = filters.length === 0 ? undefined : and(...filters);

  return db
    .select()
    .from(movies)
    .where(where)
    .orderBy(asc(movies.title), asc(movies.format))
    .all();
}

export function addMovies(
  items: MovieInput[],
  source: "scan" | "manual",
): { inserted: Movie[]; skipped: string[] } {
  const db = getDb();
  const inserted: Movie[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    const title = item.title.trim();
    if (!title) continue;

    const format: MediaFormat = isMediaFormat(item.format)
      ? item.format
      : "unknown";
    const normalized = normalizeTitle(title);
    if (!normalized) {
      skipped.push(title);
      continue;
    }

    const dedupeKey = `${normalized}::${format}`;
    if (seen.has(dedupeKey)) {
      skipped.push(title);
      continue;
    }
    seen.add(dedupeKey);

    try {
      const row = db
        .insert(movies)
        .values({
          title,
          normalizedTitle: normalized,
          format,
          source,
          createdAt: new Date(),
        })
        .returning()
        .get();
      inserted.push(row);
    } catch {
      skipped.push(title);
    }
  }

  return { inserted, skipped };
}

export function updateMovieFormat(id: number, format: MediaFormat): Movie | null {
  const db = getDb();
  try {
    return db
      .update(movies)
      .set({ format })
      .where(eq(movies.id, id))
      .returning()
      .get() ?? null;
  } catch {
    return null;
  }
}

export function deleteMovie(id: number): boolean {
  const db = getDb();
  const result = db.delete(movies).where(eq(movies.id, id)).run();
  return result.changes > 0;
}
