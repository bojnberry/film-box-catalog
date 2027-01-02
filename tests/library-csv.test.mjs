import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { fsCache: false });
const { libraryCsv, parseLibraryCsv } = jiti("../src/lib/library-csv.ts");

test("CSV preserves physical copies, metadata, special characters and safe spreadsheet text", () => {
  const record = {
    id: 1, title: 'Amélie, "édition"\nDVD', year: "2001", format: "dvd",
    watched: true, watchedAt: new Date("2020-01-02"), genres: ["Comedy", "Romance"],
    tags: ["=1+1"], imdbId: "tt0211915", imdbUrl: "https://www.imdb.com/title/tt0211915/",
    source: "manual", createdAt: new Date("2019-01-02"), disposition: "sell",
  };
  const csv = libraryCsv([record, { ...record, id: 2 }]);
  const header = libraryCsv([]);
  assert.ok(header.startsWith('\uFEFF"Copy ID","Title"'));
  assert.ok(header.endsWith("\r\n"));
  assert.equal(csv.split(header).length, 2);
  const fields = `"Amélie, ""édition""\nDVD","2001","DVD","Yes","2020-01-02T00:00:00.000Z","Comedy; Romance","'=1+1","tt0211915","https://www.imdb.com/title/tt0211915/","manual","2019-01-02T00:00:00.000Z","[""Comedy"",""Romance""]","[""=1+1""]","","","","","","","","sell"\r\n`;
  assert.equal(csv, header + '"1",' + fields + '"2",' + fields);
});

test("imports legacy exports and rejects malformed CSV before saving", () => {
  const header = [
    "Copy ID", "Title", "Release year", "Format", "Watched", "Watched at (UTC)",
    "Genres", "Tags", "IMDb ID", "IMDb URL", "Source", "Added at (UTC)",
  ].join(",");
  const row = '1,"Friends, Season 3",1996,DVD,Yes,,Comedy,Keep; Collection,tt0108778,,scan,2020-01-01T00:00:00.000Z';
  const [copy] = parseLibraryCsv(header + "\r\n" + row);
  assert.equal(copy.title, "Friends, Season 3");
  assert.deepEqual(copy.tags, ["Keep", "Collection"]);
  assert.equal(copy.watchedAt, null);
  assert.equal(copy.editionName, null);
  assert.equal(copy.disposition, "undecided");
  assert.equal(copy.barcode, null);
  assert.throws(() => parseLibraryCsv(header + "\n" + row + "\n" + row), /repeated Copy ID/);
  assert.throws(() => parseLibraryCsv(header + '\n1,"unclosed'), /Unclosed quote/);
});

test("library export and restore preserve metadata and reserve IDs across collisions", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "film-box-csv-restore-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  process.env.SQLITE_PATH = join(directory, "movies.db");
  const { getDb } = jiti("../src/lib/db.ts");
  const { movies } = jiti("../src/lib/schema.ts");
  const { getMovie, restoreLibraryCopies } = jiti("../src/lib/movies.ts");

  const source = {
    id: 1, title: "'=Archive, \"copy\"\nTwo", normalizedTitle: "archive copy two",
    format: "dvd", source: "scan", watched: true, watchedAt: new Date("2020-01-02"),
    imdbId: "tt0108778", imdbUrl: "https://www.imdb.com/title/tt0108778/", year: "1994",
    createdAt: new Date("2019-01-02"), genres: ["Comedy"], tags: ["Set; Part two", "=1+1"],
  };
  const parsed = parseLibraryCsv(libraryCsv([source, { ...source, id: 2 }]));
  assert.equal(parsed[0].title, source.title);
  assert.deepEqual(parsed[0].tags, source.tags);

  const db = getDb();
  db.insert(movies).values({ id: 1, title: "Keep me", normalizedTitle: "keep me", source: "manual" }).run();
  assert.equal(restoreLibraryCopies(parsed), 2);
  assert.equal(getMovie(1).title, "Keep me");
  const stored = getMovie(2);
  assert.equal(stored.title, source.title);
  assert.equal(stored.format, source.format);
  assert.equal(stored.source, source.source);
  assert.equal(stored.imdbId, source.imdbId);
  assert.deepEqual(stored.watchedAt, source.watchedAt);
  assert.deepEqual(stored.createdAt, source.createdAt);
  assert.deepEqual(stored.genres, source.genres);
  assert.deepEqual(stored.tags, [...source.tags].sort());
  assert.equal(getMovie(3).title, source.title);

  db.$client.exec(`
    CREATE TRIGGER reject_import BEFORE INSERT ON movies WHEN NEW.id = 5
    BEGIN SELECT raise(ABORT, 'fixture failure'); END;
  `);
  assert.throws(() => restoreLibraryCopies([
    { ...parsed[0], id: 4 }, { ...parsed[1], id: 5 },
  ]), /fixture failure/);
  assert.equal(getMovie(4), null);
});

test("two copies of the same film retain their distinct editions on export and restore", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "film-box-editions-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  process.env.SQLITE_PATH = join(directory, "source.db");
  const { getDb } = jiti("../src/lib/db.ts");
  const { movies } = jiti("../src/lib/schema.ts");
  const { getMovie, listMovies, patchMovie, restoreLibraryCopies } = jiti("../src/lib/movies.ts");
  const base = { title: "Twister", normalizedTitle: "twister", format: "dvd", source: "manual" };
  getDb().insert(movies).values([{ ...base, id: 11 }, { ...base, id: 12 }]).run();

  const edition = {
    distributor: "Warner Bros.",
    editionName: "Widescreen",
    barcode: "001234567890",
    catalogueNumber: "DVD-871",
    region: "1",
    editionNotes: 'Hinged case, with "chapter card"\nSecond line',
  };
  assert.equal(patchMovie(11, edition).movie.editionName, "Widescreen");
  patchMovie(12, { editionName: "Special Edition", region: "2" });
  assert.equal(patchMovie(12, { region: "" }).movie.region, null);
  assert.deepEqual(listMovies({ query: "001234567890" }).map(({ id }) => id), [11]);
  assert.deepEqual(listMovies({ query: "special edition" }).map(({ id }) => id), [12]);
  assert.deepEqual(listMovies({ query: "chapter card" }).map(({ id }) => id), [11]);

  const csv = libraryCsv(listMovies());
  process.env.SQLITE_PATH = join(directory, "restored.db");
  assert.equal(restoreLibraryCopies(parseLibraryCsv(csv)), 2);
  const first = getMovie(11);
  const second = getMovie(12);
  for (const [field, value] of Object.entries(edition)) assert.equal(first[field], value);
  assert.equal(second.editionName, "Special Edition");
  assert.equal(second.barcode, null);
  assert.equal(first.title, second.title);
});
