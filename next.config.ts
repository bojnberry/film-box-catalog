import { networkInterfaces } from "node:os";
import type { NextConfig } from "next";

// The phone's browser origin is the server address it opens, not the phone's IP.
const lanOrigins = Object.values(networkInterfaces()).flatMap((interfaces) =>
  (interfaces ?? [])
    .filter(({ address, family }) => family === "IPv4" && address.startsWith("192.168."))
    .map(({ address }) => address),
);

const nextConfig: NextConfig = {
  serverExternalPackages: ["better-sqlite3", "tesseract.js", "sharp"],
  allowedDevOrigins: ["127.0.0.1", "localhost", ...lanOrigins],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
