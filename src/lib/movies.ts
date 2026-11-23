import { asc, eq, like, sql } from "drizzle-orm";
import { getDb } from "./db";
import { normalizeTitle } from "./normalize";
import { movies, type Movie } from "./schema";

export function listMovies(query?: string): Movie[] {
  const db = getDb();
  const q = query?.trim();

  if (!q) {
    return db.select().from(movies).orderBy(asc(movies.title)).all();
  }

  const pattern = `%${q.replace(/[%_]/g, "")}%`;
  return db
    .select()
    .from(movies)
    .where(like(sql`lower(${movies.title})`, pattern.toLowerCase()))
    .orderBy(asc(movies.title))
    .all();
}

export function addMovies(
  titles: string[],
  source: "scan" | "manual",
): { inserted: Movie[]; skipped: string[] } {
  const db = getDb();
  const inserted: Movie[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();

  for (const raw of titles) {
    const title = raw.trim();
    if (!title) continue;

    const normalized = normalizeTitle(title);
    if (!normalized || seen.has(normalized)) {
      skipped.push(title);
      continue;
    }
    seen.add(normalized);

    try {
      const row = db
        .insert(movies)
        .values({
          title,
          normalizedTitle: normalized,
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

export function deleteMovie(id: number): boolean {
  const db = getDb();
  const result = db.delete(movies).where(eq(movies.id, id)).run();
  return result.changes > 0;
}
