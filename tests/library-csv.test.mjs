import assert from "node:assert/strict";
import { test } from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { fsCache: false });
const { libraryCsv } = jiti("../src/lib/library-csv.ts");

test("CSV preserves physical copies, metadata, special characters and safe spreadsheet text", () => {
  const record = {
    id: 1, title: 'Amélie, "édition"\nDVD', year: "2001", format: "dvd",
    watched: true, watchedAt: new Date("2020-01-02"), genres: ["Comedy", "Romance"],
    tags: ["=1+1"], imdbId: "tt0211915", imdbUrl: "https://www.imdb.com/title/tt0211915/",
    source: "manual", createdAt: new Date("2019-01-02"),
  };
  const csv = libraryCsv([record, { ...record, id: 2 }]);
  const header = libraryCsv([]);
  assert.ok(header.startsWith('\uFEFF"Copy ID","Title"'));
  assert.ok(header.endsWith("\r\n"));
  assert.equal(csv.split(header).length, 2);
  const fields = `"Amélie, ""édition""\nDVD","2001","DVD","Yes","2020-01-02T00:00:00.000Z","Comedy; Romance","'=1+1","tt0211915","https://www.imdb.com/title/tt0211915/","manual","2019-01-02T00:00:00.000Z"\r\n`;
  assert.equal(csv, header + '"1",' + fields + '"2",' + fields);
});
