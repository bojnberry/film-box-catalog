import { isDisposition, type Disposition } from "./disposition";
import { isMediaFormat, type MediaFormat } from "./format";

export const BULK_ACTIONS = {
  "mark-watched": "Mark watched",
  "mark-unwatched": "Mark unwatched",
  "add-tags": "Add tags",
  "remove-tags": "Remove tags",
  "change-format": "Change media format",
  "change-disposition": "Change Keep / Sell status",
  "add-genres": "Add genres",
  "remove-genres": "Remove genres",
  delete: "Delete selected copies",
} as const;

export type BulkActionName = keyof typeof BULK_ACTIONS;
type LabelAction = "add-tags" | "remove-tags" | "add-genres" | "remove-genres";

export type BulkAction =
  | { type: "mark-watched" | "mark-unwatched" | "delete" }
  | { type: LabelAction; names: string[] }
  | { type: "change-format"; format: MediaFormat }
  | { type: "change-disposition"; disposition: Disposition };

export function isBulkActionName(value: unknown): value is BulkActionName {
  return typeof value === "string" && Object.hasOwn(BULK_ACTIONS, value);
}

export function isLabelAction(value: BulkActionName): value is LabelAction {
  return value === "add-tags" || value === "remove-tags" ||
    value === "add-genres" || value === "remove-genres";
}

export function parseBulkAction(value: unknown): BulkAction | null {
  if (!value || typeof value !== "object") return null;
  const input = value as { type?: unknown; format?: unknown; disposition?: unknown; names?: unknown };
  const { type } = input;
  if (!isBulkActionName(type)) return null;
  if (type === "change-disposition") {
    return isDisposition(input.disposition) ? { type, disposition: input.disposition } : null;
  }
  if (type === "change-format") {
    return isMediaFormat(input.format) ? { type, format: input.format } : null;
  }
  if (isLabelAction(type)) {
    const names = input.names;
    if (!Array.isArray(names) || !names.length || names.some(
      (name) => typeof name !== "string" || !name.trim(),
    )) return null;
    return { type, names: names.map((name: string) => name.trim()) };
  }
  return { type };
}
