import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { fsCache: false });

function fixture(context) {
  const directory = mkdtempSync(join(tmpdir(), "collection-stats-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  process.env.SQLITE_PATH = join(directory, "movies.db");
  const { getDb } = jiti("../src/lib/db.ts");
  const { movies } = jiti("../src/lib/schema.ts");
  const { collectionStatistics } = jiti("../src/lib/statistics.ts");
  function add(title, format, imdbId, year = null) {
    return getDb().insert(movies).values({
      title, normalizedTitle: title.toLowerCase(), source: "manual", format, imdbId, year,
    }).returning().get().id;
  }
  return { add, collectionStatistics };
}

test("statistics count every format but rank each film once across copies and preserve remakes", (context) => {
  const { add, collectionStatistics } = fixture(context);
  const { setMovieGenres } = jiti("../src/lib/movies.ts");
  const { saveCredits } = jiti("../src/lib/credits.ts");
  assert.equal(collectionStatistics().films, 0);
  setMovieGenres(add("Sabrina", "dvd", "tt0047437"), ["Drama", "Comedy"]);
  setMovieGenres(add("Sabrina", "bluray", "tt0047437"), ["Drama", "Romance"]);
  setMovieGenres(add("Sabrina", "vhs", "tt0114319"), ["Comedy"]);
  add("Unlinked", "unknown", null, "2001");
  add("Unlinked", "dvd", null, "2001");
  add("Unlinked", "vhs", null);
  saveCredits({ imdbId: "tt0047437", credits: { actors: ["Hepburn", "Hepburn"], directors: ["Wilder"] } });
  saveCredits({ imdbId: "tt0114319", credits: { actors: ["Ford"], directors: ["Pollack"] } });
  const stats = collectionStatistics();
  assert.equal(stats.copies, 6);
  assert.equal(stats.films, 4);
  assert.deepEqual(stats.formats, { dvd: 2, bluray: 1, vhs: 2, unknown: 1 });
  assert.deepEqual(stats.genres.map(({ name, count }) => ({ name, count })), [
    { name: "Comedy", count: 2 }, { name: "Drama", count: 1 }, { name: "Romance", count: 1 },
  ]);
  assert.deepEqual(stats.allCast.map(({ name, count }) => ({ name, count })), [{ name: "Ford", count: 1 }, { name: "Hepburn", count: 1 }]);
  assert.deepEqual(stats.directors.find(row => row.name === "Wilder").keys, ["tt0047437"]);
  assert.deepEqual(stats.genres[0].keys.sort(), ["tt0047437", "tt0114319"]);
  assert.equal(stats.catalogue.filter(row => row.key === "tt0047437").length, 2);
  assert.equal(stats.withDirectors, 2);
  assert.equal(stats.missing, 0);
});

test("fills missing credits once per IMDb ID, skipping unavailable titles and resuming in batches", async (context) => {
  const { add, collectionStatistics } = fixture(context);
  const { loadMissingCredits } = jiti("../src/lib/credits.ts");
  const oldKey = process.env.OMDB_API_KEY;
  process.env.OMDB_API_KEY = "fixture";
  context.after(() => {
    if (oldKey === undefined) delete process.env.OMDB_API_KEY;
    else process.env.OMDB_API_KEY = oldKey;
  });
  for (let index = 1; index <= 12; index++) add("Film " + index, "dvd", "tt" + (100 + index));
  add("Another copy", "bluray", "tt102");
  add("Local title", "vhs", null);
  const calls = context.mock.method(globalThis, "fetch", async (url) => {
    const imdbID = new URL(url).searchParams.get("i");
    if (imdbID === "tt101") return Response.json({ Response: "False" });
    return Response.json({ imdbID, Actors: "Star, Actor " + imdbID, Director: "Director A, Director B" });
  });
  const signal = new AbortController().signal;
  let after = await loadMissingCredits(signal);
  assert.equal(calls.mock.callCount(), 4);
  assert.equal(collectionStatistics().missing, 9);
  while (after) after = await loadMissingCredits(signal, after);
  const stats = collectionStatistics();
  assert.equal(calls.mock.callCount(), 12);
  assert.equal(stats.missing, 1);
  assert.equal(stats.allCast.length, 12);
  assert.equal(stats.allCast[0].name, "Star");
  assert.equal(stats.allCast[0].keys.length, 11);
  assert.deepEqual(stats.directors.map((entry) => entry.count), [11, 11]);
});

test("cast rankings include unclassified people and cache each film once", async context => {
  const { add, collectionStatistics } = fixture(context);
  const { loadCast } = jiti("../src/lib/tmdb.ts");
  add("A", "dvd", "tt101");
  add("A", "bluray", "tt101");
  add("B", "dvd", "tt102");
  const calls = context.mock.method(globalThis, "fetch", async url => {
    if (url.includes("/find/")) return Response.json(url.includes("tt101")
      ? { movie_results: [{ id: 1 }] } : { tv_results: [{ id: 2 }] });
    assert.match(url, /movie\/1\/credits|tv\/2\/aggregate_credits/);
    return Response.json({ cast: [
      { name: "A", gender: 1 }, { name: "B", gender: 2 },
      { name: "C", gender: 3 }, { name: "D" }, { name: "A", gender: 1 },
    ] });
  });
  const signal = new AbortController().signal;
  await loadCast(signal, "");
  await loadCast(signal, "");
  assert.equal(calls.mock.callCount(), 4);
  const stats = collectionStatistics();
  assert.equal(stats.castMissing, 0);
  assert.equal(stats.allCast.length, 4);
  assert.deepEqual(stats.actresses.map(p => [p.name, p.count]), [["A", 2]]);
  assert.deepEqual(stats.actors.map(p => [p.name, p.count]), [["B", 2]]);
});
