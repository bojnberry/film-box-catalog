import type { MediaFormat } from "./format";

export type ScannedTitle = {
  title: string;
  format: MediaFormat;
  confidence?: "high" | "medium" | "low";
};
