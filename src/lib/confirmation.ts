import { createHmac, randomBytes } from "node:crypto";
import type { DuplicateWarning } from "./ownership";

export type Confirmation = {
  token: string;
  warnings: DuplicateWarning[];
  deleteCount?: number;
};

const secrets = globalThis as typeof globalThis & { movieBoxConfirmationSecret?: Buffer };

export function requireConfirmation(
  operation: unknown,
  submittedToken: unknown,
  warnings: DuplicateWarning[],
  deleteCount?: number,
): Confirmation | null {
  if (!warnings.length && deleteCount === undefined && submittedToken === undefined) {
    return null;
  }
  const hour = Math.floor(Date.now() / 3_600_000);
  const secret = process.env.MOVIE_CONFIRMATION_SECRET?.trim() ||
    (secrets.movieBoxConfirmationSecret ??= randomBytes(32));
  const signature = (time: number) => createHmac("sha256", secret)
    .update(JSON.stringify([time, operation, warnings, deleteCount]))
    .digest("base64url");

  if (submittedToken === signature(hour) || submittedToken === signature(hour - 1)) {
    return null;
  }
  return { token: signature(hour), warnings, deleteCount };
}
