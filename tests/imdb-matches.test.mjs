import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createJiti } from "jiti";

test("Jack Frost copies resolve independently and relinking preserves the physical copy", async context => {
  const dir = mkdtempSync(join(tmpdir(), "imdb-matches-"));
  const previous = { SQLITE_PATH: process.env.SQLITE_PATH, OMDB_API_KEY: process.env.OMDB_API_KEY };
  context.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  });
  process.env.SQLITE_PATH = join(dir, "library.db");
  process.env.OMDB_API_KEY = "test";
  const jiti = createJiti(import.meta.url, { fsCache: false });
  const { addMovies, getMovie, listMovies, patchMovie, updateMovie } = jiti("../src/lib/movies.ts");
  const { lookupImdbById, lookupImdbByTitle, movieChoices } = jiti("../src/lib/imdb.ts");
  const films = [
    { Title: "Jack Frost", Year: "1998", imdbID: "tt0141109", Genre: "Comedy" },
    { Title: "Jack Frost", Year: "1979", imdbID: "tt0079357", Genre: "Animation" },
  ];
  context.mock.method(globalThis, "fetch", async url => {
    const q = new URL(url).searchParams;
    return Response.json(q.has("s")
      ? { Search: films.filter(f => !q.has("y") || f.Year === q.get("y")) }
      : films.find(f => f.imdbID === q.get("i")) ?? { Response: "False" });
  });
  const title = "Jack Frost";
  const dvd = { title, format: "dvd" };
  const vhs = { title, format: "vhs" };
  assert.equal((await movieChoices(title, "")).length, 2);
  assert.equal(await lookupImdbByTitle(title), null);
  assert.equal((await lookupImdbByTitle(title + " (1979)")).year, "1979");
  await assert.rejects(addMovies([dvd, vhs], "scan"), /Jack Frost/);
  assert.equal(listMovies().length, 0);
  const { inserted } = await addMovies([
    { ...dvd, imdbId: "tt0141109" }, { ...vhs, imdbId: "tt0079357" },
  ], "scan");
  assert.deepEqual(inserted.map(row => row.year), ["1998", "1979"]);
  const id = inserted[1].id;
  const original = getMovie(inserted[0].id);
  const wrong = await lookupImdbById("tt0141109");
  patchMovie(id, { imdbId: wrong.imdbId }, undefined, wrong);
  updateMovie(id, { watched: true, tags: ["keep"], barcode: "00123" });
  const match = await lookupImdbById("tt0079357");
  patchMovie(id, { imdbId: match.imdbId }, undefined, match);
  const corrected = getMovie(id);
  assert.equal(corrected.year, "1979");
  assert.deepEqual(corrected.genres, ["Animation"]);
  assert.equal(corrected.watched, true);
  assert.deepEqual(corrected.tags, ["keep"]);
  assert.equal(corrected.barcode, "00123");
  assert.deepEqual(getMovie(inserted[0].id), original);
  assert.ok((await addMovies([{ ...dvd, imdbId: "tt0141109" }], "scan")).confirmation);
});
