import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createJiti } from "jiti";
import Database from "better-sqlite3";

const jiti = createJiti(import.meta.url, { fsCache: false });

test("initializes a fresh isolated collection", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "film-box-test-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  process.env.SQLITE_PATH = join(directory, "movies.db");
  const { listMovies } = jiti("../src/lib/movies.ts");
  assert.deepEqual(listMovies(), []);
});

test("migrates the legacy index while preserving metadata and relationships", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "film-box-legacy-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "movies.db");
  const legacy = new Database(path);
  legacy.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE movies (
      id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, normalized_title TEXT NOT NULL,
      format TEXT NOT NULL, source TEXT NOT NULL, watched INTEGER NOT NULL,
      watched_at INTEGER, imdb_id TEXT, year TEXT, created_at INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX movies_title_format_uidx ON movies (normalized_title, format);
    CREATE TABLE tags (id INTEGER PRIMARY KEY, name TEXT NOT NULL, normalized_name TEXT NOT NULL UNIQUE);
    CREATE TABLE movie_tags (
      movie_id INTEGER REFERENCES movies(id) ON DELETE CASCADE,
      tag_id INTEGER REFERENCES tags(id) ON DELETE CASCADE,
      PRIMARY KEY (movie_id, tag_id)
    );
    INSERT INTO movies VALUES (41, 'Arrival', 'arrival', 'dvd', 'scan', 1, 5000, 'tt2543164', '2016', 4000);
    INSERT INTO tags VALUES (2, 'Favorite', 'favorite');
    INSERT INTO movie_tags VALUES (41, 2);
  `);
  process.env.SQLITE_PATH = path;
  const { getMovie } = jiti("../src/lib/movies.ts");
  const movie = getMovie(41);
  assert.equal(movie.editionName, null);
  assert.equal(movie.distributor, null);
  assert.equal(movie.watched, true);
  assert.equal(movie.watchedAt.getTime(), 5000);
  assert.equal(movie.createdAt.getTime(), 4000);
  assert.equal(movie.imdbId, "tt2543164");
  assert.equal(movie.year, "2016");
  assert.equal(movie.source, "scan");
  assert.deepEqual(movie.tags, ["Favorite"]);
  assert.deepEqual(legacy.pragma("foreign_key_check"), []);
  assert.equal(legacy.pragma("index_list(movies)").find((index) => index.name === "movies_title_format_idx").unique, 0);
  legacy.exec("INSERT INTO movies (id, title, normalized_title, format, source, watched, watched_at, imdb_id, year, created_at) SELECT 42, title, normalized_title, format, source, watched, watched_at, imdb_id, year, created_at FROM movies WHERE id = 41");
  legacy.close();
  process.env.SQLITE_PATH = join(directory, "another.db");
  assert.equal(getMovie(41), null);
  process.env.SQLITE_PATH = path;
  assert.deepEqual(getMovie(41), movie);
  assert.equal(getMovie(42).title, "Arrival");
});

test("additional copies require confirmation, including within a scan", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "film-box-copies-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const previousKey = process.env.OMDB_API_KEY;
  delete process.env.OMDB_API_KEY;
  context.after(() => {
    if (previousKey !== undefined) process.env.OMDB_API_KEY = previousKey;
  });
  process.env.SQLITE_PATH = join(directory, "movies.db");
  const { addMovies, listMovies, patchMovie } = jiti("../src/lib/movies.ts");
  const dvd = { title: "Arrival", format: "dvd" };
  const batch = [dvd, dvd];
  const scan = await addMovies(batch, "scan");
  assert.equal(scan.confirmation.warnings[0].additionalCopies, 2);
  assert.equal(listMovies().length, 0);
  assert.equal((await addMovies(batch, "scan", scan.confirmation.token)).inserted.length, 2);

  const prior = await addMovies([dvd], "manual");
  assert.equal(prior.confirmation.warnings[0].possible.dvd, 2);
  const bluray = await addMovies([{ ...dvd, format: "bluray" }], "manual");
  const id = bluray.inserted[0].id;
  const patch = patchMovie(id, { format: "dvd" });
  assert.equal(listMovies().find((copy) => copy.id === id).format, "bluray");
  assert.equal(patchMovie(id, { format: "dvd" }, patch.confirmation.token).movie.format, "dvd");
  const stale = await addMovies([dvd], "manual", prior.confirmation.token);
  assert.equal(stale.confirmation.warnings[0].possible.dvd, 3);
  assert.equal(listMovies().length, 3);
});

test("matching distinguishes IMDb conflicts, different years, and uncertain titles", () => {
  const { matchingFilm, createOwnershipLookup } = jiti("../src/lib/ownership.ts");
  const base = { normalizedTitle: "the thing", imdbId: null, year: "1982" };
  const first = { ...base, id: 1, title: "The Thing", imdbId: "tt0084787", format: "dvd" };
  const other = { ...first, id: 2, imdbId: "tt9999999", format: "bluray" };
  assert.equal(matchingFilm(first, other), "different");
  assert.equal(matchingFilm(base, { ...base, year: "2011" }), "different");
  assert.equal(matchingFilm(base, { ...base, year: null }), "possible");
  assert.equal(matchingFilm(base, first), "confirmed");
  assert.equal(createOwnershipLookup([first, other])(base).possible.dvd, 1);
});

test("same-format filter surfaces possible copies without confirming their identity", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "film-box-ownership-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  process.env.SQLITE_PATH = join(directory, "movies.db");
  const { getDb } = jiti("../src/lib/db.ts");
  const { movies } = jiti("../src/lib/schema.ts");
  const { listMovies } = jiti("../src/lib/movies.ts");
  const film = { title: "The Thing", normalizedTitle: "the thing", source: "manual", year: "1982" };
  getDb().insert(movies).values([
    { ...film, id: 1, imdbId: "tt0084787", format: "dvd" },
    { ...film, id: 2, imdbId: "tt0084787", format: "dvd" },
    { ...film, id: 3, imdbId: "tt0084787", format: "bluray" },
    { ...film, id: 4, imdbId: "tt0905372", year: "2011", format: "dvd" },
    { ...film, id: 5, year: null, format: "dvd" },
    { ...film, id: 6, title: "Brazil", normalizedTitle: "brazil", year: null, format: "dvd" },
    { ...film, id: 7, title: "Brazil", normalizedTitle: "brazil", year: null, format: "dvd" },
    { ...film, id: 8, title: "Sabrina", normalizedTitle: "sabrina", imdbId: "tt0047437", year: "1954", format: "dvd" },
    { ...film, id: 9, title: "Sabrina", normalizedTitle: "sabrina", imdbId: "tt0114319", year: "1995", format: "dvd" },
  ]).run();
  const ids = (options) => listMovies(options).map((copy) => copy.id);
  assert.deepEqual(ids({ ownership: "same-format" }), [6, 7, 1, 2, 4, 5]);
  assert.deepEqual(ids({ ownership: "same-format", format: "dvd", query: "Brazil" }), [6, 7]);
  assert.deepEqual(ids({ ownership: "same-format", format: "bluray" }), []);
  const titleOnly = listMovies({ ownership: "same-format", query: "Brazil" })[0];
  assert.equal(titleOnly.ownership.confirmed.dvd, 1);
  assert.equal(titleOnly.ownership.possible.dvd, 1);
  assert.deepEqual(ids({ ownership: "multiple-formats", format: "dvd", query: "Thing" }), [1, 2]);
  assert.deepEqual(ids({ ownership: "multiple-formats", format: "bluray" }), [3]);
  const dvd = listMovies({ ownership: "same-format", query: "Thing" })[0];
  assert.deepEqual(dvd.ownership.confirmed, { dvd: 2, bluray: 1, vhs: 0, unknown: 0 });
  assert.equal(dvd.ownership.possible.dvd, 1);
});

test("sorts in both directions with stable ties and missing values last", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "film-box-sort-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  process.env.SQLITE_PATH = join(directory, "movies.db");
  const { getDb } = jiti("../src/lib/db.ts");
  const { movies } = jiti("../src/lib/schema.ts");
  const { listMovies, setMovieGenres } = jiti("../src/lib/movies.ts");
  const copy = { title: "Arrival", normalizedTitle: "arrival", format: "dvd", source: "manual" };
  getDb().insert(movies).values([
    { ...copy, id: 1, year: "2016", createdAt: new Date(1000) },
    { ...copy, id: 2, year: "2016", createdAt: new Date(2000), watched: true },
    { ...copy, id: 3, title: "Brazil", year: "1985", format: "bluray", createdAt: new Date(3000) },
    { ...copy, id: 4, title: "Contact", createdAt: new Date(4000) },
  ]).run();
  setMovieGenres(1, ["Drama", "Action"]);
  setMovieGenres(2, ["Comedy"]);
  setMovieGenres(3, ["Drama"]);
  const ids = (sort, direction) => listMovies({ sort, direction }).map((movie) => movie.id);
  assert.deepEqual(ids(), [1, 2, 3, 4]);
  assert.deepEqual(ids("title", "desc"), [4, 3, 1, 2]);
  assert.deepEqual(ids("year", "asc"), [3, 1, 2, 4]);
  assert.deepEqual(ids("year", "desc"), [1, 2, 3, 4]);
  assert.deepEqual(ids("genre", "asc"), [1, 2, 3, 4]);
  assert.deepEqual(ids("genre", "desc"), [3, 2, 1, 4]);
  assert.deepEqual(ids("format", "asc"), [3, 1, 2, 4]);
  assert.deepEqual(ids("format", "desc"), [1, 2, 4, 3]);
  assert.deepEqual(ids("watched", "asc"), [1, 3, 4, 2]);
  assert.deepEqual(ids("watched", "desc"), [2, 1, 3, 4]);
  assert.deepEqual(ids("added", "asc"), [1, 2, 3, 4]);
  assert.deepEqual(ids("added", "desc"), [4, 3, 2, 1]);
});

test("bulk label changes preserve unrelated assignments and watched dates", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "film-box-bulk-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  process.env.SQLITE_PATH = join(directory, "movies.db");
  const { getDb } = jiti("../src/lib/db.ts");
  const { movies } = jiti("../src/lib/schema.ts");
  const { getMovie, modifyMovies, setMovieGenres, setMovieTags } = jiti("../src/lib/movies.ts");
  const copy = { title: "Arrival", normalizedTitle: "arrival", format: "dvd", source: "manual" };
  const watchedAt = new Date("2020-01-02");
  getDb().insert(movies).values([
    { ...copy, id: 1, watched: true, watchedAt },
    { ...copy, id: 2 },
  ]).run();
  setMovieTags(1, ["Keep", "Archive"]);
  setMovieGenres(2, ["Drama", "Comedy"]);

  const apply = (action) => assert.equal(modifyMovies([1, 2], action).affectedCount, 2);
  apply({ type: "add-tags", names: ["Weeknight", "weeknight"] });
  apply({ type: "remove-tags", names: ["KEEP"] });
  apply({ type: "add-genres", names: ["Horror"] });
  apply({ type: "remove-genres", names: ["Drama"] });
  assert.deepEqual(getMovie(1).tags, ["Archive", "Weeknight"]);
  assert.deepEqual(getMovie(2).tags, ["Weeknight"]);
  assert.deepEqual(getMovie(1).genres, ["Horror"]);
  assert.deepEqual(getMovie(2).genres, ["Comedy", "Horror"]);
  apply({ type: "mark-watched" });
  assert.deepEqual(getMovie(1).watchedAt, watchedAt);
  assert.equal(getMovie(2).watched, true);
  assert.equal(getMovie(2).watchedAt.toISOString().slice(11), "00:00:00.000Z");
  apply({ type: "mark-unwatched" });
  assert.equal(getMovie(1).watched, false);
  assert.equal(getMovie(2).watchedAt, null);
});

test("bulk updates validate missing IDs and roll back a late write failure", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "film-box-rollback-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  process.env.SQLITE_PATH = join(directory, "movies.db");
  const { getDb } = jiti("../src/lib/db.ts");
  const { movies } = jiti("../src/lib/schema.ts");
  const { getMovie, listTags, modifyMovies } = jiti("../src/lib/movies.ts");
  const copy = { title: "Arrival", normalizedTitle: "arrival", format: "dvd", source: "manual" };
  const db = getDb();
  db.insert(movies).values([{ ...copy, id: 1 }, { ...copy, id: 2 }]).run();
  db.$client.exec(`
    CREATE TRIGGER fail_second_tag BEFORE INSERT ON movie_tags
    WHEN NEW.movie_id = 2 BEGIN SELECT raise(ABORT, 'fixture failure'); END;
  `);
  assert.deepEqual(modifyMovies([1, 404], { type: "mark-watched" }), { missing: true });
  assert.equal(getMovie(1).watched, false);
  assert.throws(() => modifyMovies([1, 2], { type: "add-tags", names: ["Weeknight"] }), /fixture failure/);
  assert.deepEqual(getMovie(1).tags, []);
  assert.deepEqual(getMovie(2).tags, []);
  assert.deepEqual(listTags(), []);
});

test("bulk format and delete confirm the full selection before committing", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "film-box-bulk-format-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  process.env.SQLITE_PATH = join(directory, "movies.db");
  const { getDb } = jiti("../src/lib/db.ts");
  const { movies } = jiti("../src/lib/schema.ts");
  const { getMovie, modifyMovies } = jiti("../src/lib/movies.ts");
  const film = { title: "Arrival", normalizedTitle: "arrival", source: "manual", imdbId: "tt2543164" };
  getDb().insert(movies).values([
    { ...film, id: 1, format: "dvd" },
    { ...film, id: 2, format: "bluray" },
    { ...film, id: 3, format: "vhs" },
  ]).run();
  const action = { type: "change-format", format: "dvd" };
  const preview = modifyMovies([2, 3], action);
  assert.equal(preview.confirmation.warnings.length, 1);
  assert.equal(preview.confirmation.warnings[0].confirmed.dvd, 1);
  assert.equal(preview.confirmation.warnings[0].additionalCopies, 2);
  assert.equal(getMovie(2).format, "bluray");
  assert.ok(modifyMovies([2], action, preview.confirmation.token).confirmation);
  assert.equal(modifyMovies([3, 2], action, preview.confirmation.token).affectedCount, 2);
  assert.equal(getMovie(3).format, "dvd");
  const deletion = modifyMovies([2, 3], { type: "delete" });
  assert.equal(deletion.confirmation.deleteCount, 2);
  assert.ok(getMovie(2));
  assert.equal(modifyMovies([2, 3], { type: "delete" }, deletion.confirmation.token).affectedCount, 2);
  assert.equal(getMovie(2), null);
  assert.ok(getMovie(1));
});

test("the online backup includes uncheckpointed WAL commits", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "film-box-backup-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const original = new Database(join(directory, "source.db"));
  context.after(() => original.close());
  original.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; CREATE TABLE movies (title TEXT)");
  original.prepare("INSERT INTO movies VALUES (?)").run("Arrival");
  const backup = join(directory, "backup.db");
  await original.backup(backup);

  const restored = new Database(backup, { readonly: true, fileMustExist: true });
  try {
    assert.equal(restored.pragma("integrity_check", { simple: true }), "ok");
    assert.deepEqual(restored.prepare("SELECT title FROM movies").all(), [{ title: "Arrival" }]);
  } finally {
    restored.close();
  }
});

test("the client confirmation flow sends no write retry when cancelled", async (context) => {
  const { confirmedRequest } = jiti("../src/lib/confirmed-request.ts");
  const confirmation = { token: "fixture", warnings: [], deleteCount: 2 };
  const requests = [];
  context.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "/api/movies/bulk");
    assert.equal(options.method, "POST");
    const body = JSON.parse(options.body);
    requests.push(body);
    return body.confirmationToken === "fixture"
      ? Response.json({ affectedCount: 2 })
      : Response.json({ confirmation }, { status: 409 });
  });
  const operation = { ids: [1, 2], action: { type: "delete" } };
  assert.equal(await confirmedRequest("/api/movies/bulk", "POST", operation, async () => false), null);
  assert.deepEqual(requests, [operation]);
  assert.deepEqual(
    await confirmedRequest("/api/movies/bulk", "POST", operation, async (preview) => {
      assert.deepEqual(preview, confirmation);
      return true;
    }),
    { affectedCount: 2 },
  );
  assert.deepEqual(requests, [operation, operation, { ...operation, confirmationToken: "fixture" }]);
});

test("editing a copy title updates search and preserves its metadata", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "film-box-title-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  process.env.SQLITE_PATH = join(directory, "movies.db");
  const { getDb } = jiti("../src/lib/db.ts");
  const { movies } = jiti("../src/lib/schema.ts");
  const { getMovie, listMovies, patchMovie, setMovieTags } = jiti("../src/lib/movies.ts");
  const db = getDb();
  const row = db.insert(movies).values({
    title: "Friends", normalizedTitle: "friends", format: "dvd", source: "scan",
    imdbId: "tt0108778", year: "1994", watched: true, watchedAt: new Date("2020-01-02"),
  }).returning().get();
  setMovieTags(row.id, ["Keep"]);
  const before = getMovie(row.id);
  const renamed = patchMovie(row.id, { title: " Friends — Season 3 " }).movie;
  assert.equal(renamed.title, "Friends — Season 3");
  assert.equal(renamed.normalizedTitle, "friends season 3");
  assert.deepEqual(renamed, { ...before, title: renamed.title, normalizedTitle: renamed.normalizedTitle });
  assert.deepEqual(listMovies({ query: "Season 3" }).map(({ id }) => id), [row.id]);
  assert.equal(patchMovie(row.id, { title: "!!!" }), null);
});

test("a cached V2 connection upgrades in place before V3 reads or CSV restores", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "film-box-schema-reload-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "movies.db");
  process.env.SQLITE_PATH = path;

  const oldConnection = new Database(path);
  oldConnection.exec(`
    CREATE TABLE movies (
      id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, normalized_title TEXT NOT NULL,
      format TEXT NOT NULL, source TEXT NOT NULL, watched INTEGER NOT NULL,
      watched_at INTEGER, imdb_id TEXT, year TEXT, created_at INTEGER NOT NULL
    );
    INSERT INTO movies VALUES (7, 'Twister', 'twister', 'dvd', 'manual', 1,
      5000, 'tt0117998', '1996', 4000);
  `);
  globalThis.__movieBoxDatabase?.sqlite.close();
  globalThis.__movieBoxDatabase = { path, sqlite: oldConnection, db: {} };

  const { getDb } = jiti("../src/lib/db.ts");
  const { listMovies, restoreLibraryCopies } = jiti("../src/lib/movies.ts");
  const { parseLibraryCsv } = jiti("../src/lib/library-csv.ts");
  const [existing] = listMovies();
  assert.equal(existing.id, 7);
  assert.equal(existing.watchedAt.getTime(), 5000);
  assert.equal(existing.distributor, null);
  assert.equal(oldConnection.open, false);
  assert.equal(getDb(), getDb());

  const csv = "Copy ID,Title,Release year,Format,Watched,Watched at (UTC),Genres,Tags,IMDb ID,IMDb URL,Source,Added at (UTC)\n"
    + "8,Arrival,2016,Blu-ray,No,,Drama,Keep,tt2543164,,manual,2020-01-01T00:00:00.000Z";
  assert.equal(restoreLibraryCopies(parseLibraryCsv(csv)), 1);
  const [restored, unchanged] = listMovies();
  assert.deepEqual(restored.tags, ["Keep"]);
  assert.equal(restored.distributor, null);
  assert.deepEqual(unchanged, existing);
});

test("an IMDb title link survives enrichment for a copy catalogued under an alternate title", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "film-box-imdb-link-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  process.env.SQLITE_PATH = join(directory, "movies.db");
  const oldKey = process.env.OMDB_API_KEY;
  process.env.OMDB_API_KEY = "fixture";
  context.after(() => {
    if (oldKey === undefined) delete process.env.OMDB_API_KEY;
    else process.env.OMDB_API_KEY = oldKey;
  });

  const { getDb } = jiti("../src/lib/db.ts");
  const { movies } = jiti("../src/lib/schema.ts");
  const { enrichMovieFromImdb, patchMovie, setMovieTags } = jiti("../src/lib/movies.ts");
  const { parseImdbTitleReference } = jiti("../src/lib/imdb.ts");
  const { id } = getDb().insert(movies).values({
    title: "English release title", normalizedTitle: "english release title", format: "dvd",
    watched: true, source: "scan", distributor: "Example Video",
  }).returning({ id: movies.id }).get();
  setMovieTags(id, ["Dubbed"]);
  assert.equal(parseImdbTitleReference("TT0117998"), "tt0117998");
  assert.equal(parseImdbTitleReference("https://www.imdb.com.example.org/title/tt0117998/"), null);
  assert.equal(parseImdbTitleReference("https://www.imdb.com/name/nm0117998/"), null);
  const patch = patchMovie(id, { imdbId: "https://www.imdb.com/title/tt0117998/?ref_=example" });
  assert.equal(patch.movie.imdbUrl, "https://www.imdb.com/title/tt0117998/");

  const mock = context.mock.method(globalThis, "fetch", async (input) => {
    const url = new URL(input);
    assert.equal(url.searchParams.get("i"), "tt0117998");
    assert.equal(url.searchParams.get("s"), null);
    return Response.json({
      imdbID: "tt0117998", Title: "Original title", Year: "1996", Genre: "Drama",
      Actors: "First Actor, Second Actor", Director: "N/A",
    });
  });
  const enriched = await enrichMovieFromImdb(id);
  assert.equal(mock.mock.callCount(), 1);
  assert.equal(enriched.title, "English release title");
  assert.equal(enriched.imdbId, "tt0117998");
  assert.equal(enriched.year, "1996");
  assert.equal(enriched.watched, true);
  assert.equal(enriched.distributor, "Example Video");
  assert.deepEqual(enriched.tags, ["Dubbed"]);
  assert.deepEqual(enriched.genres, ["Drama"]);
  const { collectionStatistics } = jiti("../src/lib/statistics.ts");
  const stats = collectionStatistics();
  assert.equal(stats.missing, 0);
  assert.deepEqual(stats.actors.map(({ name }) => name), ["First Actor", "Second Actor"]);
  assert.deepEqual(stats.directors, []);
});

test("split separate cases or one shared edition, retaining independent films and CSV groups", async context => {
  const dir = mkdtempSync(join(tmpdir(), "film-split-"));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  process.env.SQLITE_PATH = join(dir, "movies.db");
  context.mock.method(globalThis, "fetch", async () => Response.json({ Response: "False" }));
  const { addMovies, getMovie, listMovies, updateMovie, restoreLibraryCopies } = jiti("../src/lib/movies.ts");
  const { collectionStatistics } = jiti("../src/lib/statistics.ts");
  const { libraryCsv, parseLibraryCsv } = jiti("../src/lib/library-csv.ts");
  const dvd = title => ({ title, format: "dvd" });
  const original = "Hairspray / Dinner with Friends";
  const existingId = (await addMovies([dvd(original)], "scan")).inserted[0].id;
  updateMovie(existingId, { watched: true, tags: ["keep"] });
  await addMovies([dvd("Hairspray"), dvd("Dinner with Friends")], "scan", undefined,
    { shared: false, existingId, expectedTitle: original });
  assert.equal(getMovie(existingId).watched, true);
  assert.deepEqual(getMovie(existingId).tags, ["keep"]);
  assert.equal(collectionStatistics().copies, 2);
  const items = ["Face/Off", "Two", "Three"].map(dvd);
  const result = await addMovies(items, "scan", undefined, { shared: true, expectedTitle: "Triple" });
  const [a,b] = result.inserted;
  assert.equal(getMovie(a.id).title, "Face/Off");
  assert.equal(getMovie(a.id).companions.length, 2);
  updateMovie(a.id, { watched: true, distributor: "Test" });
  assert.equal(getMovie(b.id).watched, false);
  assert.equal(getMovie(b.id).distributor, "Test");
  assert.equal(collectionStatistics().copies, 3);
  assert.equal(collectionStatistics().films, 5);
  assert.equal(collectionStatistics().formats.dvd, 3);
  const backup = libraryCsv(listMovies());
  restoreLibraryCopies(parseLibraryCsv(backup));
  assert.equal(collectionStatistics().copies, 6);
  assert.equal(getMovie(a.id).companions.length, 2);
});
