import assert from "node:assert/strict";
import { test } from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { fsCache: false });
const { parseTitles } = jiti("../src/lib/vision.ts");
const { mergeOcrPasses, titlesFromOcrText } = jiti("../src/lib/ocr.ts");

test("vision keeps physical copies, unreadable rows and a reported count shortfall", () => {
  const entries = parseTitles(JSON.stringify({
    shelfFormat: "dvd",
    visibleCopies: 7,
    titles: [
      { title: "Twister", format: "dvd" },
      { title: "", format: "dvd" },
      { title: "Twister", format: "dvd" },
      { title: "Ocean's Eleven", format: "dvd" },
      { title: null, format: "dvd" },
      { title: "Ocean's Eleven", format: "dvd" },
    ],
  }));
  assert.deepEqual(entries.map(({ title }) => title), [
    "Twister", "", "Twister", "Ocean's Eleven", "", "Ocean's Eleven", "",
  ]);
  assert.ok(entries.every(({ format }) => format === "dvd"));
  assert.equal(parseTitles('["Twister", "Twister"]').length, 2);
  assert.deepEqual(parseTitles('{"visibleCopies":99999999,"titles":[]}'), []);
});

test("OCR keeps in-pass repeat titles without multiplying reads across orientations", () => {
  const first = titlesFromOcrText("Twister\nOcean’s Eleven");
  const second = titlesFromOcrText("Twister\nTwister\nOcean’s Eleven\nOcean’s Eleven");
  assert.deepEqual(mergeOcrPasses([first, second, first]).map(({ title }) => title),
    ["Twister", "Ocean’s Eleven", "Twister", "Ocean’s Eleven"]);
});

test("an independent case count adds a blank when recognition misses a whole case", async () => {
  const { scanWithCaseCount } = jiti("../src/lib/vision.ts");
  const recognized = JSON.stringify({
    visibleCopies: 25,
    titles: Array.from({ length: 25 }, (_, index) => ({ title: `Movie ${index + 1}`, format: "dvd" })),
  });
  const entries = await scanWithCaseCount(async (_, timeout) =>
    timeout ? '{"visibleCopies":26}' : recognized,
  );
  assert.equal(entries.length, 26);
  assert.deepEqual(entries.at(-1), { title: "", format: "unknown", needsReview: true });
  assert.equal(entries[24].title, "Movie 25");

  for (const count of ['{"visibleCopies":24}', '{"visibleCopies":null}', '{"visibleCopies":999}', "malformed"]) {
    assert.equal((await scanWithCaseCount(async (_, timeout) => timeout ? count : recognized)).length, 25);
  }
  assert.equal((await scanWithCaseCount(async (_, timeout) => {
    if (timeout) throw new Error("count request timed out");
    return recognized;
  })).length, 25);
});

test("audit inserts and flags a best guess between matching neighbors", async () => {
  const { scanWithCaseCount } = jiti("../src/lib/vision.ts");
  const caddyshack = { title: "Caddyshack", format: "dvd" };
  const storm = { title: "The Perfect Storm", format: "dvd" };
  const guess = { title: "Sphere", format: "dvd" };
  const recognized = JSON.stringify({ visibleCopies: 3, titles: [caddyshack, storm] });
  const compare = (titles) => scanWithCaseCount(async (_, timeout) =>
    timeout ? JSON.stringify({ visibleCopies: titles.length, titles }) : recognized,
  );
  assert.deepEqual(await compare([caddyshack, guess, storm]), [
    caddyshack, { ...guess, needsReview: true }, storm,
  ]);
  const ambiguous = await compare([caddyshack, guess, caddyshack, storm]);
  assert.deepEqual(ambiguous.map(({ title }) => title), ["Caddyshack", "The Perfect Storm", "", ""]);
});
