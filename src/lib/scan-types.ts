import type { MediaFormat } from "./format";

export type ScannedTitle = {
  title: string;
  format: MediaFormat;
  needsReview?: boolean;
};
