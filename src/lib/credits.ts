import { and, eq, gt, isNull } from "drizzle-orm";
import { getDb } from "./db";
import { lookupImdbById, type ImdbLookup } from "./imdb";
import { filmCredits, movies } from "./schema";

export function saveCredits(lookup: ImdbLookup) {
  if (!lookup.credits) return;
  getDb().insert(filmCredits)
    .values({ imdbId: lookup.imdbId, ...lookup.credits })
    .onConflictDoUpdate({ target: filmCredits.imdbId, set: lookup.credits })
    .run();
}

export function missingCredits(after = "") {
  return getDb().selectDistinct({ imdbId: movies.imdbId }).from(movies)
    .leftJoin(filmCredits, eq(movies.imdbId, filmCredits.imdbId))
    .where(and(gt(movies.imdbId, after), isNull(filmCredits.imdbId)))
    .orderBy(movies.imdbId)
    .all()
    .flatMap(({ imdbId }) => imdbId && /^tt\d+$/.test(imdbId) ? [imdbId] : []);
}

// Keep each request short and retain progress if OMDb reaches its quota.
export async function loadMissingCredits(signal: AbortSignal, after = "") {
  const pending = missingCredits(after);
  const batch = pending.slice(0, 4);
  signal.throwIfAborted();
  const results = await Promise.allSettled(batch.map(async (imdbId) => {
    const lookup = await lookupImdbById(imdbId);
    if (lookup?.credits) saveCredits(lookup);
  }));
  if (results.some((result) => result.status === "rejected")) return undefined;
  return pending.length > batch.length ? batch.at(-1) : undefined;
}
