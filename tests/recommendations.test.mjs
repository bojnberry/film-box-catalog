import assert from "node:assert/strict";
import { test } from "node:test";
import { createJiti } from "jiti";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const jiti = createJiti(import.meta.url, { fsCache: false, alias: { "@": resolve("src") } });
const { recommendMovies } = jiti("../src/lib/recommendations.ts");

test("Watch selects eligible copies across formats before drawing distinct films", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "film-box-watch-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  process.env.SQLITE_PATH = join(directory, "movies.db");
  delete process.env.CURSOR_APP_ID;
  const { getDb } = jiti("../src/lib/db.ts");
  const { movies } = jiti("../src/lib/schema.ts");
  const { GET } = jiti("../src/app/api/movies/recommendations/route.ts");
  const copies = [
    ["Arrival", "dvd", false],
    ["Brazil", "bluray", true],
    ["Twister", "vhs", false],
    ["Arrival", "vhs", false],
    ["Jaws", "unknown", false],
  ];
  getDb().insert(movies).values(copies.map(([title, format, watched]) => ({
    title, normalizedTitle: title.toLowerCase(), format, watched, source: "manual",
  }))).run();

  async function picks(query) {
    const response = await GET(new Request(`http://localhost/api/movies/recommendations?${query}`));
    assert.equal(response.status, 200);
    const { movies } = await response.json();
    return movies.map(({ title, format }) => [title, format]).sort();
  }

  const discs = "format=dvd&format=bluray";
  assert.deepEqual(await picks(discs), [["Arrival", "dvd"], ["Brazil", "bluray"]]);
  assert.deepEqual(await picks(`${discs}&watched=false`), [["Arrival", "dvd"]]);
  assert.deepEqual(await picks("format=vhs"), [["Arrival", "vhs"], ["Twister", "vhs"]]);
  assert.deepEqual(await picks("format=unknown"), [["Jaws", "unknown"]]);
  assert.equal((await picks("")).length, 3);
});

test("draws up to three films without repeating physical copies or collapsing known remakes", () => {
  const original = { id: 1, normalizedTitle: "the thing", imdbId: "tt0084787", year: "1982" };
  const remake = { ...original, id: 2, imdbId: "tt0905372", year: "2011" };
  const brazil = { id: 3, normalizedTitle: "brazil", imdbId: null, year: "1985" };
  const fourth = { id: 4, normalizedTitle: "arrival", imdbId: null, year: null };
  const library = [original, remake, brazil, fourth, { ...original, id: 5 }];
  assert.deepEqual(recommendMovies(library, () => 0.99).map(({ id }) => id), [5, 4, 3]);
  assert.deepEqual(recommendMovies(library, () => 0.25).map(({ id }) => id), [2, 5, 3]);
  assert.equal(library.length, 5);
  assert.deepEqual(recommendMovies([original, { ...original, id: 5 }], () => 0), [original]);
  assert.deepEqual(recommendMovies([original, remake], () => 0), [original, remake]);
  assert.deepEqual(recommendMovies([]), []);
});
