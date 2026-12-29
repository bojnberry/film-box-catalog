import { eq, isNull, gt, and } from "drizzle-orm";
import { getDb } from "./db";
import { movies, tmdbCast } from "./schema";

export function hasTmdb() {
  return Boolean(process.env.TMDB_READ_TOKEN?.trim());
}

export function pendingCast(after = "") {
  return getDb().selectDistinct({ imdbId: movies.imdbId }).from(movies)
    .leftJoin(tmdbCast, eq(movies.imdbId, tmdbCast.imdbId))
    .where(and(gt(movies.imdbId, after), isNull(tmdbCast.imdbId)))
    .orderBy(movies.imdbId).all()
    .flatMap(({ imdbId }) => imdbId && /^tt\d+$/.test(imdbId) ? [imdbId] : []);
}

async function request(path: string, signal: AbortSignal) {
  const response = await fetch("https://api.themoviedb.org/3/" + path, {
    headers: { Authorization: "Bearer " + process.env.TMDB_READ_TOKEN?.trim() },
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("TMDB request failed " + response.status);
  return response.json();
}

async function lookup(imdbId: string, signal: AbortSignal) {
  const found = await request("find/" + imdbId + "?external_source=imdb_id", signal);
  const movie = found.movie_results?.[0]?.id;
  const series = found.tv_results?.[0]?.id;
  const path = Number.isInteger(movie) ? `movie/${movie}/credits`
    : Number.isInteger(series) ? `tv/${series}/aggregate_credits` : null;
  if (!path) return [];
  const { cast } = await request(path, signal);
  if (!Array.isArray(cast)) throw new Error("Missing TMDB cast");
  return cast.flatMap(person => typeof person?.name === "string" && person.name.trim()
    ? [{ name: String(person.name).trim(), gender: Number(person.gender) || 0 }] : []);
}

export async function loadCast(signal: AbortSignal, after: string) {
  const pending = pendingCast(after);
  const batch = pending.slice(0, 4);
  await Promise.all(batch.map(async imdbId => {
    const people = await lookup(imdbId, signal);
    signal.throwIfAborted();
    if (people.length) getDb().insert(tmdbCast).values({ imdbId, people }).onConflictDoNothing().run();
  }));
  return pending.length > batch.length ? batch.at(-1) : undefined;
}
