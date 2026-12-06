import assert from "node:assert/strict";
import { test } from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { fsCache: false });
const { parseTitles } = jiti("../src/lib/vision.ts");

test("Grok preserves spine order, duplicate titles, unreadable positions and confidence", () => {
  const titles = parseTitles(JSON.stringify({
    shelfFormat: "dvd",
    titles: [
      { title: "Caddyshack", confidence: "high" },
      { title: "Sphere", confidence: "low" },
      { title: "The Perfect Storm", confidence: "high" },
      { title: "UNREADABLE", confidence: "low" },
      { title: "Twister", confidence: "high" },
      { title: "Twister", confidence: "medium" },
    ],
  }), true);
  assert.deepEqual(titles.map(({ title, confidence }) => [title, confidence]), [
    ["Caddyshack", "high"], ["Sphere", "low"], ["The Perfect Storm", "high"],
    ["", "low"], ["Twister", "high"], ["Twister", "medium"],
  ]);
  assert.ok(titles.every(({ format }) => format === "dvd"));
  assert.equal(parseTitles('["Twister","Twister"]').length, 1);
});
