import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { createJiti } from "jiti";

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "movie-box-sales-"));
const originalPath = process.env.SQLITE_PATH;
const jiti = createJiti(import.meta.url, { fsCache: false, alias: { "@": path.resolve("src") } });
const { getDb } = jiti("../src/lib/db.ts");
const { movies } = jiti("../src/lib/schema.ts");
const { getMovie, listMovies, modifyMovies, patchMovie, setMovieGenres, setMovieTags, restoreLibraryCopies } = jiti("../src/lib/movies.ts");
const { libraryCsv, parseLibraryCsv } = jiti("../src/lib/library-csv.ts");
const { recordSale, undoSale, saleArchive, salesDashboard, saleInventoryCsv, salesHistoryCsv } = jiti("../src/lib/sales.ts");
const { parseSaleAmount } = jiti("../src/lib/disposition.ts");
const { parseBulkAction } = jiti("../src/lib/bulk-actions.ts");

let sequence = 0;
beforeEach(() => {
  process.env.SQLITE_PATH = path.join(directory, `test-${++sequence}.db`);
});
after(() => {
  globalThis.__movieBoxDatabase?.sqlite.close();
  delete globalThis.__movieBoxDatabase;
  if (originalPath === undefined) delete process.env.SQLITE_PATH;
  else process.env.SQLITE_PATH = originalPath;
  fs.rmSync(directory, { recursive: true, force: true });
});

function insert(title, extra = {}) {
  return getDb().insert(movies).values({
    title, normalizedTitle: title.toLowerCase(), source: "manual", format: "dvd", ...extra,
  }).returning().get();
}

test("migration preserves original copies and initializes selling status", () => {
  const old = new Database(process.env.SQLITE_PATH);
  old.exec(`CREATE TABLE movies (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL,
    normalized_title TEXT NOT NULL, format TEXT NOT NULL DEFAULT 'unknown',
    source TEXT NOT NULL, watched INTEGER NOT NULL DEFAULT 0,
    watched_at INTEGER, imdb_id TEXT, year TEXT, created_at INTEGER NOT NULL
  );
  INSERT INTO movies(id,title,normalized_title,format,source,watched,imdb_id,year,created_at)
    VALUES(42,'Capricorn One','capricorn one','vhs','scan',1,'tt0077294','1977',1234567);`);
  old.close();
  const [copy] = listMovies();
  assert.equal(copy.id, 42);
  assert.equal(copy.format, "vhs");
  assert.equal(copy.imdbId, "tt0077294");
  assert.equal(copy.watched, true);
  assert.equal(copy.createdAt.getTime(), 1234567);
  assert.equal(copy.disposition, "undecided");
  assert.equal(salesDashboard().totalCents, 0);
  assert.equal(salesDashboard().counts.undecided, 1);
});

test("same-title separate copies stay independent; a shared case has one disposition", () => {
  const a = insert("Duplicate"), b = insert("Duplicate");
  const sharedA = insert("First", { caseId: "triple", barcode: "00123" });
  const sharedB = insert("Second", { caseId: "triple", barcode: "00123" });
  patchMovie(a.id, { disposition: "sell" });
  assert.equal(getMovie(b.id).disposition, "undecided");
  assert.equal(listMovies({ disposition: "sell", ownership: "same-format" }).length, 1);
  const result = modifyMovies([sharedA.id], { type: "change-disposition", disposition: "sell" });
  assert.equal(result.affectedCount, 2);
  assert.equal(getMovie(sharedB.id).disposition, "sell");
  const { inventory, counts } = salesDashboard();
  assert.equal(inventory.length, 2);
  assert.equal(counts.sell, 2);
  assert.equal(counts.undecided, 1);
  const csv = saleInventoryCsv(inventory);
  assert.match(csv, /00123/);
  assert.match(csv, /First; Second/);
  assert.equal(csv.trim().split(/\r?\n/).length, 3);
});

test("sale snapshot archives whole cases and lot proceeds once; undo restores metadata", () => {
  const a = insert("First", { caseId: "box", disposition: "sell", barcode: "00001", watched: true });
  const b = insert("Second", { caseId: "box", disposition: "sell", barcode: "00001" });
  const c = insert("Third", { disposition: "sell", format: "vhs" });
  const keeper = insert("First", { disposition: "keep" });
  setMovieGenres(a.id, ["Horror"]);
  setMovieTags(b.id, ["Lightning; Video"]);
  const id = recordSale([a.id, b.id, c.id], 2501);
  assert.deepEqual(listMovies().map((movie) => movie.id), [keeper.id]);
  const view = salesDashboard();
  assert.equal(view.totalCents, 2501);
  assert.equal(view.soldCaseCount, 2);
  assert.equal(view.history[0].filmCount, 3);
  assert.equal(view.history[0].caseCount, 2);
  assert.equal(view.inventory.length, 0);
  assert.match(salesHistoryCsv(view.history), /25\.01/);
  const archive = parseLibraryCsv(saleArchive(id));
  assert.equal(archive.length, 3);
  assert.equal(archive.find((movie) => movie.id === a.id).barcode, "00001");
  assert.throws(() => recordSale([a.id, b.id, c.id], 2501), /selection changed/);
  assert.equal(undoSale(id), 3);
  assert.equal(salesDashboard().totalCents, 0);
  assert.equal(salesDashboard().inventory.length, 2);
  assert.equal(getMovie(a.id).watched, true);
  assert.deepEqual(getMovie(a.id).genres, ["Horror"]);
  assert.deepEqual(getMovie(b.id).tags, ["Lightning; Video"]);
  assert.equal(getMovie(a.id).caseId, getMovie(b.id).caseId);
  assert.equal(undoSale(id), null);
});

test("partial shared case and unmarked copy sales are rejected without side effects", () => {
  const a = insert("First", { caseId: "box", disposition: "sell" });
  const b = insert("Second", { caseId: "box", disposition: "sell" });
  const c = insert("Keep", { disposition: "keep" });
  assert.throws(() => recordSale([a.id], 100), /every film/);
  assert.throws(() => recordSale([a.id, b.id, c.id], 100), /selection changed/);
  assert.throws(() => recordSale([a.id, a.id], 100), /distinct copies/);
  assert.throws(() => recordSale([a.id, b.id], 1.5), /positive CAD/);
  assert.equal(listMovies().length, 3);
  assert.equal(salesDashboard().history.length, 0);
});

test("SQLite rollback cannot archive only part of a sale", () => {
  const a = insert("First", { disposition: "sell" });
  const b = insert("Blocked", { disposition: "sell" });
  const sqlite = globalThis.__movieBoxDatabase.sqlite;
  sqlite.exec(`CREATE TRIGGER prevent_removal BEFORE DELETE ON movies WHEN OLD.id = ${b.id} BEGIN SELECT RAISE(ABORT,'blocked'); END;`);
  assert.throws(() => recordSale([a.id, b.id], 1000), /blocked/);
  assert.equal(listMovies().length, 2);
  assert.equal(salesDashboard().history.length, 0);
});

test("CSV retains selling status and legacy export restores Undecided", () => {
  const a = insert("Legacy");
  patchMovie(a.id, { disposition: "keep" });
  const csv = libraryCsv(listMovies());
  assert.equal(parseLibraryCsv(csv)[0].disposition, "keep");
  const legacy = csv.replace(/,"Disposition"\r\n/, "\r\n").replace(/,"keep"\r\n/, "\r\n");
  assert.equal(parseLibraryCsv(legacy)[0].disposition, "undecided");
  assert.equal(restoreLibraryCopies(parseLibraryCsv(csv)), 1);
  assert.equal(listMovies({ disposition: "keep" }).length, 2);
});

test("CAD parsing is exact and bulk parser validates allowed statuses", () => {
  assert.equal(parseSaleAmount("12.05"), 1205);
  assert.equal(parseSaleAmount(" 0.1 "), 10);
  for (const invalid of ["", "0", "-1", "1.005", "1e2", "NaN", "Infinity", "2.00x"]) assert.equal(parseSaleAmount(invalid), null);
  assert.deepEqual(parseBulkAction({ type: "change-disposition", disposition: "sell" }), { type: "change-disposition", disposition: "sell" });
  assert.equal(parseBulkAction({ type: "change-disposition", disposition: "sold" }), null);
});

test("sale HTTP handlers reject invalid amounts, archive, and restore a recorded sale", async () => {
  const { GET, POST } = jiti("../src/app/api/sales/route.ts");
  const archiveRoute = jiti("../src/app/api/sales/[id]/route.ts");
  const exportRoute = jiti("../src/app/api/sales/export/route.ts");
  const a = insert("HTTP Sale", { disposition: "sell" });
  const request = (body) => new Request("http://localhost/api/sales", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  let response = await POST(request({ ids: [a.id], proceedsCents: "25.00" }));
  assert.equal(response.status, 400);
  response = await POST(request({ ids: [a.id], proceedsCents: 2500 }));
  assert.equal(response.status, 201);
  const { saleId } = await response.json();
  response = await GET(new Request("http://localhost/api/sales"));
  assert.equal((await response.json()).totalCents, 2500);
  const context = { params: Promise.resolve({ id: String(saleId) }) };
  response = await archiveRoute.GET(new Request("http://localhost/api/sales/" + saleId), context);
  assert.match(await response.text(), /HTTP Sale/);
  response = await exportRoute.GET(new Request("http://localhost/api/sales/export?kind=history"));
  assert.match(await response.text(), /25\.00/);
  response = await archiveRoute.DELETE(new Request("http://localhost/api/sales/" + saleId, { method: "DELETE" }), context);
  assert.equal((await response.json()).restoredCount, 1);
  assert.equal(getMovie(a.id).disposition, "sell");
});
