export const SORT_FIELDS = {
  title: "Title",
  year: "Release year",
  format: "Media format",
  genre: "Genre",
  watched: "Watched status",
  added: "Date added",
} as const;

export type SortField = keyof typeof SORT_FIELDS;
export type SortDirection = "asc" | "desc";
export type OwnershipFilter = "same-format" | "multiple-formats";

export function isSortField(value: unknown): value is SortField {
  return typeof value === "string" && Object.hasOwn(SORT_FIELDS, value);
}
