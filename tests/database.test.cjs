const { test } = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { createJiti } = require("jiti");

const jiti = createJiti(__filename, { fsCache: false });

test("initializes a fresh isolated collection", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "film-box-test-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  process.env.SQLITE_PATH = join(directory, "movies.db");
  const { listMovies } = jiti("../src/lib/movies.ts");
  assert.deepEqual(listMovies(), []);
});
