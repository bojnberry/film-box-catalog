export const EDITION_FIELDS = [
  ["distributor", "distributor", "Distributor"],
  ["editionName", "edition_name", "Edition name"],
  ["barcode", "barcode", "Barcode"],
  ["catalogueNumber", "catalogue_number", "Catalogue number"],
  ["region", "region", "Region"],
  ["editionNotes", "edition_notes", "Edition notes"],
] as const;

export type EditionField = typeof EDITION_FIELDS[number][0];
export type EditionDetails = Record<EditionField, string | null>;
