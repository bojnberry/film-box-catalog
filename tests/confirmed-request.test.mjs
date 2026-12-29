import { test } from "node:test";
import assert from "node:assert/strict";
import { createJiti } from "jiti";

const { confirmedRequest } = createJiti(import.meta.url, { fsCache: false })("../src/lib/confirmed-request.ts");

test("ambiguous save returns to review without retrying or asking about duplicates", async context => {
  const calls = context.mock.method(globalThis, "fetch", async () =>
    Response.json({ ambiguous: ["Jack Frost"], error: "Pick a year" }, { status: 409 }));
  let received;
  const result = await confirmedRequest("/api/movies", "POST", {}, () => assert.fail("unexpected duplicate"),
    (titles, message) => { received = { titles, message }; });
  assert.equal(result, null);
  assert.deepEqual(received, { titles: ["Jack Frost"], message: "Pick a year" });
  assert.equal(calls.mock.callCount(), 1);
});

test("duplicate approval resubmits the server token", async context => {
  context.mock.method(globalThis, "fetch", async (_, options) =>
    JSON.parse(options.body).confirmationToken === "confirmed"
      ? Response.json({ insertedCount: 2 })
      : Response.json({ confirmation: { token: "confirmed" } }, { status: 409 }));
  assert.deepEqual(await confirmedRequest("/api/movies", "POST", {}, async () => true), { insertedCount: 2 });
});

test("ordinary save errors retain the server message", async context => {
  context.mock.method(globalThis, "fetch", async () => Response.json({ error: "Save unavailable" }, { status: 500 }));
  await assert.rejects(confirmedRequest("/api/movies", "POST", {}, async () => false), /Save unavailable/);
});
