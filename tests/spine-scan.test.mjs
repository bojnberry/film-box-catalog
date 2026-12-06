import assert from "node:assert/strict";
import { test } from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { fsCache: false });
const { parseTitles } = jiti("../src/lib/vision.ts");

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

test("Ollama returns ordered, flagged guesses with a single vision request", async (context) => {
  const { extractTitlesWithOllama } = jiti("../src/lib/ollama.ts");
  const caddyshack = { title: "Caddyshack", format: "dvd" };
  const storm = { title: "The Perfect Storm", format: "dvd" };
  const guess = { title: "Sphere", format: "dvd", needsReview: true };
  const content = JSON.stringify({ visibleCopies: 3, titles: [caddyshack, guess, storm] });
  const fetchMock = context.mock.method(globalThis, "fetch", async (url, options) => {
    assert.ok(url.endsWith("/api/chat"));
    const [{ content: prompt }] = JSON.parse(options.body).messages;
    assert.match(prompt, /visibleCopies/);
    assert.match(prompt, /needsReview/);
    return Response.json({ message: { content } });
  });
  assert.deepEqual(await extractTitlesWithOllama({ buffer: Buffer.from("fixture") }), [
    caddyshack, guess, storm,
  ]);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test("scan falls back to Ollama and reports failures from both vision engines", async () => {
  const { extractTitlesFromImage } = jiti("../src/lib/extract.ts");
  const params = { buffer: Buffer.from("fixture"), mimeType: "image/jpeg" };
  const titles = [{ title: "Sphere", format: "dvd" }];
  const providers = {
    hasGrok: () => true,
    hasOllama: async () => true,
    grok: async () => { throw new Error("Request timed out"); },
    ollama: async () => titles,
  };
  assert.deepEqual(await extractTitlesFromImage(params, providers), {
    titles, engine: "ollama", warning: "Grok Vision failed: Request timed out",
  });
  await assert.rejects(extractTitlesFromImage(params, {
    ...providers,
    ollama: async () => { throw new Error("Model llava not found"); },
  }), /Grok Vision failed: Request timed out Ollama failed: Model llava not found/);
  await assert.rejects(extractTitlesFromImage(params, {
    ...providers, hasGrok: () => false, hasOllama: async () => false,
  }), /No vision engine available/);
});
