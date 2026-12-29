import { getDb } from "./db";
import { missingCredits } from "./credits";
import { isOmdbConfigured } from "./imdb";
import { genresForMovies } from "./movies";
import { pendingCast, hasTmdb } from "./tmdb";
import { filmCredits, movies, tmdbCast } from "./schema";
import type { FormatCounts } from "./ownership";

type Ranking = Map<string, { name: string; films: Set<string> }>;

function count(ranking: Ranking, film: string, names: string[]) {
  for (const name of names) {
    const key = name.trim().toLowerCase();
    if (!key || key === "n/a") continue;
    const entry = ranking.get(key) ?? { name: name.trim(), films: new Set<string>() };
    entry.films.add(film);
    ranking.set(key, entry);
  }
}

function ranked(ranking: Ranking) {
  return Array.from(ranking.values(), ({ name, films }) => ({ name, count: films.size, keys: [...films] }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "en"));
}

export function collectionStatistics() {
  const db = getDb();
  const copies = db.select({
    id: movies.id, caseId: movies.caseId, imdbId: movies.imdbId, title: movies.normalizedTitle, display: movies.title,
    year: movies.year, format: movies.format,
  }).from(movies).all();
  const labels = genresForMovies(copies.map(({ id }) => id));
  const credits = new Map(db.select().from(filmCredits).all().map((row) => [row.imdbId, row]));
  const formats: FormatCounts = { dvd: 0, bluray: 0, vhs: 0, unknown: 0 };
  const films = new Set<string>();
  const genres: Ranking = new Map();
  const cast = new Map(db.select().from(tmdbCast).all().map(row => [row.imdbId, row.people]));
  const allCast: Ranking = new Map();
  const actresses: Ranking = new Map();
  let withCast = 0;
  const actors: Ranking = new Map();
  const directors: Ranking = new Map();
  let withActors = 0;
  let withDirectors = 0;

  const catalogue = [];
  const cases = new Set<string>();
  for (const copy of copies) {
    const caseKey = copy.caseId ?? `single:${copy.id}`;
    if (!cases.has(caseKey)) formats[copy.format]++;
    cases.add(caseKey);
    // Keep ambiguous copies separate, just as the library does for possible matches.
    const film = copy.imdbId || (copy.year ? JSON.stringify([copy.title, copy.year]) : `copy:${copy.id}`);
    catalogue.push({ caseKey, key: film, id: copy.id, title: copy.display, year: copy.year, format: copy.format });
    count(genres, film, labels.get(copy.id) ?? []);
    if (films.has(film)) continue;
    films.add(film);
    const people = credits.get(film);
    const members = cast.get(film) ?? [];
    if (members.length) withCast++;
    const names = [...(people?.actors ?? []), ...members.map(person => person.name)];
    if (names.length) withActors++;
    count(allCast, film, names);
    count(actors, film, members.filter(p => p.gender === 2).map(p => p.name));
    count(actresses, film, members.filter(p => p.gender === 1).map(p => p.name));
    if (!people) continue;
    if (people.directors.length) withDirectors++;
    count(directors, film, people.directors);
  }

  return {
    catalogue, copies: cases.size, films: films.size, formats,
    genres: ranked(genres), actors: ranked(actors), directors: ranked(directors),
    actresses: ranked(actresses), allCast: ranked(allCast), withCast,
    castMissing: pendingCast().length, tmdbConfigured: hasTmdb(),
    withActors, withDirectors, missing: missingCredits().length, configured: isOmdbConfigured(),
  };
}

export type Statistics = ReturnType<typeof collectionStatistics>;
