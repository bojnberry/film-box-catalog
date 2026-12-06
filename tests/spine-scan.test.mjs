import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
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
    const [{ content: prompt, images }] = JSON.parse(options.body).messages;
    const { format, width, height } = await sharp(Buffer.from(images[0], "base64")).metadata();
    assert.deepEqual({ format, width, height }, { format: "jpeg", width: 8, height: 12 });
    assert.match(prompt, /lettering on that specific case/);
    assert.match(prompt, /visibleCopies/);
    assert.match(prompt, /needsReview/);
    return Response.json({ message: { content } });
  });
  const buffer = await sharp({ create: { width: 12, height: 8, channels: 3, background: "white" } })
    .jpeg().withMetadata({ orientation: 6 }).toBuffer();
  assert.deepEqual(await extractTitlesWithOllama({ buffer }), [
    { ...caddyshack, needsReview: true }, guess, { ...storm, needsReview: true },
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

test("vision JPEG prep rotates phone photos and caps the long edge without cropping", async () => {
  const { toVisionJpeg } = jiti("../src/lib/vision.ts");
  const buffer = await sharp({
    create: { width: 4000, height: 3000, channels: 3, background: "white" },
  }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const { format, width, height, orientation } = await sharp(await toVisionJpeg(buffer)).metadata();
  assert.deepEqual({ format, width, height, orientation }, {
    format: "jpeg", width: 1350, height: 1800, orientation: undefined,
  });
});

test("shelf sections preserve width and cover a rotated stack from top to bottom", async () => {
  const { shelfSections } = jiti("../src/lib/scan-sections.ts");
  const pixels = Buffer.from(Array.from({length: 12}, (_, y) =>
    Array.from({length: 12}, () => [y < 4 ? 255 : 0, 0, y >= 8 ? 255 : 0]).flat(),
  ).flat());
  const source = await sharp(pixels, {raw: {width: 12, height: 12, channels: 3}}).png().toBuffer();
  const sections = await shelfSections(source, true);
  assert.equal(sections.length, 3);
  const first = await sharp(sections[0]).stats();
  const last = await sharp(sections[2]).stats();
  assert.ok(first.channels[2].mean > 200);
  assert.ok(last.channels[0].mean > 200);
  const sizes = await Promise.all(sections.map(async (section) => {
    const { width, height } = await sharp(section).metadata();
    return { width, height };
  }));
  assert.deepEqual(sizes, Array.from({ length: 3 }, () => ({ width: 12, height: 4 })));
});

test("section scans cap provider waits and retain ordered results when a section times out", async () => {
  const { scanShelfSections } = jiti("../src/lib/scan-sections.ts");
  const buffer = await sharp({ create: { width: 12, height: 12, channels: 3, background: "white" } })
    .png().toBuffer();
  let calls = 0;
  const result = await scanShelfSections(buffer, false, async ({ timeoutCapMs }) => {
    assert.equal(timeoutCapMs, 60_000);
    const section = ++calls;
    if (section === 2) throw new Error("Timed out");
    return [{ title: `Film ${section}`, format: "dvd" }];
  });
  assert.equal(calls, 3);
  assert.deepEqual(result.titles.map(({ title }) => title), ["Film 1", "Film 3"]);
  assert.match(result.warning, /section 2 of 3/);
});
