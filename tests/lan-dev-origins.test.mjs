import assert from "node:assert/strict";
import { networkInterfaces } from "node:os";
import { test } from "node:test";
import { createJiti } from "jiti";
import { isCsrfOriginAllowed } from "next/dist/server/app-render/csrf-protection.js";

const jiti = createJiti(import.meta.url, { fsCache: false });
const { allowedDevOrigins } = jiti("../next.config.ts").default;

test("Next.js allows local addresses and rejects unrelated development origins", () => {
  const addresses = Object.values(networkInterfaces()).flat()
    .filter((entry) => entry?.family === "IPv4" && entry.address.startsWith("192.168."))
    .map(({ address }) => address);
  for (const host of ["localhost", "127.0.0.1", ...addresses]) {
    assert.equal(isCsrfOriginAllowed(host, allowedDevOrigins), true, host);
  }
  for (const host of ["example.com", "192.168.example.com", "10.0.0.10"]) {
    assert.equal(isCsrfOriginAllowed(host, allowedDevOrigins), false, host);
  }
});
