import test from "node:test";
import assert from "node:assert/strict";
import { createJiti } from "jiti";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("OMDb queue preserves links, backs off and checks corrections per copy", async t => {
  const directory = mkdtempSync(join(tmpdir(), "omdb-review-"));
  const old = { ...process.env };
  process.env.SQLITE_PATH = join(directory,"test.db");
  process.env.OMDB_API_KEY = "test";
  const jiti = createJiti(import.meta.url);
  const { getSqlite } = await jiti.import("../src/lib/db.ts");
  const { configure, dashboard, step, decide } = await jiti.import("../src/lib/omdb-worker.ts");
  const db = getSqlite();
  t.after(() => {
    db.close();
    for (const name of ["SQLITE_PATH","OMDB_API_KEY"]) {
      if (old[name] === undefined) delete process.env[name];
      else process.env[name] = old[name];
    }
    rmSync(directory,{ recursive:true, force:true });
  });
  const choices = [
    { Title:"Jack Frost", Year:"1979", imdbID:"tt0079357" },
    { Title:"Jack Frost", Year:"1998", imdbID:"tt0141109" },
  ];
  let limited = true;
  t.mock.method(globalThis,"fetch",async url => {
    if (limited) return Response.json({ Response:"False", Error:"Request limit reached!" },{ status:429 });
    const id = new URL(url).searchParams.get("i");
    return Response.json({ Response:"True", ...(id ? {
      ...choices.find(hit=>hit.imdbID===id), Genre:"Family", Actors:"Example", Director:"Director",
    } : { Search:choices }) });
  });
  db.exec(`INSERT INTO movies(title, normalized_title, source, format, created_at, imdb_id) VALUES
    ('Jack Frost','jack frost','scan','dvd',1,'tt0141109'),
    ('Jack Frost','jack frost','scan','vhs',2,NULL)`);
  await step();
  assert.equal(dashboard().used,0);
  configure("audit");
  await step();
  assert.match(dashboard().message,/limit/);
  await step();
  assert.equal(dashboard().used,1);
  limited = false;
  for (let i=0;i<3;i++) {
    db.exec("UPDATE omdb_settings SET next_at=0");
    await step();
  }
  const { flags,pending } = dashboard();
  assert.equal(pending,0);
  assert.equal(flags.length,2);
  assert.equal(flags[0].year,"1998");
  assert.equal(flags[0].link,"tt0141109");
  assert.equal(flags[1].link,"");
  await decide(flags[0],null);
  await decide(flags[1],"tt0079357");
  await assert.rejects(decide(flags[1],"tt0141109"));
  assert.deepEqual(db.prepare("SELECT imdb_id FROM movies ORDER BY id").pluck().all(),["tt0141109","tt0079357"]);
});
