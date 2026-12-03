import assert from "node:assert/strict";
import { test } from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { fsCache: false });
const { compareScan, scanReviewCsv } = jiti("../src/lib/scan-review.ts");

test("scan comparison distinguishes formats, remakes and possible title-only matches", () => {
  const copy = { title: "The Thing", normalizedTitle: "the thing", imdbId: "tt0084787", year: "1982", format: "dvd" };
  const copies = [
    { ...copy, id: 1 },
    { ...copy, id: 2 },
    { id: 3, title: "Click (2006)", normalizedTitle: "click 2006", imdbId: null, year: null, format: "unknown" },
  ];
  const results = compareScan([
    { title: "The Thing (1982)", format: "dvd" },
    { title: "The Thing (1982)", format: "bluray" },
    { title: "The Thing (2011)", format: "dvd" },
    { title: "The Thing", format: "dvd" },
    { title: "Click (2006)", format: "dvd" },
    { title: "", format: "unknown" },
  ], copies);
  assert.deepEqual(results.map((row) => row.status), ["same", "other", "unowned", "possible", "unknown", "incomplete"]);
  assert.deepEqual(results.map((row) => row.canAcceptMissingFormat), [false, true, true, false, false, false]);
  assert.deepEqual(results.map((row) => row.canAcceptUnowned), [false, false, true, false, false, false]);
  assert.equal(results[0].confirmed.dvd, 2);
  assert.equal(results[3].possible.dvd, 2);
  assert.equal(results[4].confirmed.unknown, 1);
});

test("scan CSV includes unaccepted rows, comparison status and copy counts", () => {
  const detected = { title: 'Amélie, "édition"', format: "dvd" };
  const [comparison] = compareScan([detected], []);
  const csv = scanReviewCsv([{ ...detected, accepted: false, comparison }]);
  assert.ok(csv.includes('"Owned: DVD"'));
  assert.ok(csv.includes('"Possible: Blu-ray"'));
  assert.ok(csv.includes('"Amélie, ""édition""","DVD","No match found","No","0"'));
});
