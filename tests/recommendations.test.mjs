import assert from "node:assert/strict";
import { test } from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { fsCache: false });
const { recommendMovies } = jiti("../src/lib/recommendations.ts");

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
