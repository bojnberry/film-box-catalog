import { desc, eq } from "drizzle-orm";
import { getDb } from "./db";
import { physicalCaseKey, type Disposition } from "./disposition";
import { EDITION_FIELDS, type EditionDetails } from "./edition";
import { FORMAT_LABELS, type MediaFormat } from "./format";
import { libraryCsv, parseLibraryCsv } from "./library-csv";
import { listMovies, restoreLibraryCopies } from "./movies";
import { movies, sales } from "./schema";
import { serializeCsv } from "./csv";

export type SaleCase = EditionDetails & {
  key: string;
  copies: { id: number; title: string; year: string | null; imdbId: string | null }[];
  format: MediaFormat;
};

export type SaleSummary = Omit<typeof sales.$inferSelect, "archiveCsv">;
export type SalesDashboard = {
  inventory: SaleCase[];
  counts: Record<Disposition, number>;
  history: SaleSummary[];
  totalCents: number;
  soldCaseCount: number;
};

export class SaleConflict extends Error {}

export function salesDashboard(): SalesDashboard {
  const db = getDb();
  const groups = new Map<string, SaleCase>();
  const counts: Record<Disposition, number> = { keep: 0, sell: 0, undecided: 0 };
  const seen = new Set<string>();
  for (const copy of db.select().from(movies).orderBy(movies.title, movies.id).all()) {
    const key = physicalCaseKey(copy);
    if (!seen.has(key)) {
      seen.add(key);
      counts[copy.disposition]++;
    }
    if (copy.disposition !== "sell") continue;
    let group = groups.get(key);
    if (!group) {
      group = {
        key, copies: [], format: copy.format, distributor: copy.distributor,
        editionName: copy.editionName, barcode: copy.barcode, catalogueNumber: copy.catalogueNumber,
        region: copy.region, editionNotes: copy.editionNotes,
      };
      groups.set(key, group);
    }
    group.copies.push({ id: copy.id, title: copy.title, year: copy.year, imdbId: copy.imdbId });
  }
  const history = db.select({
    id: sales.id, soldAt: sales.soldAt, proceedsCents: sales.proceedsCents,
    caseCount: sales.caseCount, filmCount: sales.filmCount, titles: sales.titles,
  }).from(sales).orderBy(desc(sales.soldAt), desc(sales.id)).all();
  return {
    inventory: [...groups.values()], counts, history,
    totalCents: history.reduce((sum, sale) => sum + sale.proceedsCents, 0),
    soldCaseCount: history.reduce((sum, sale) => sum + sale.caseCount, 0),
  };
}

export function recordSale(ids: number[], proceedsCents: number) {
  if (!ids.length || ids.some((id) => !Number.isSafeInteger(id) || id <= 0) ||
      new Set(ids).size !== ids.length || !Number.isSafeInteger(proceedsCents) ||
      proceedsCents <= 0 || proceedsCents > 999999999) {
    throw new SaleConflict("Select distinct copies and enter a positive CAD amount.");
  }
  const db = getDb();
  return db.transaction(() => {
    const selected = new Set(ids);
    const all = listMovies();
    const copies = all.filter((copy) => selected.has(copy.id));
    if (copies.length !== ids.length || copies.some((copy) => copy.disposition !== "sell")) {
      throw new SaleConflict("The selection changed. Refresh the selling list before recording the sale.");
    }
    const keys = new Set(copies.map(physicalCaseKey));
    if (all.some((copy) => keys.has(physicalCaseKey(copy)) && !selected.has(copy.id))) {
      throw new SaleConflict("Select every film in a shared case. Refresh the selling list and try again.");
    }
    // The complete library CSV snapshot preserves labels, physical case relationships,
    // original IDs and dates. Only delete from active ownership after archiving.
    const sale = db.insert(sales).values({
      soldAt: new Date(), proceedsCents, caseCount: keys.size, filmCount: copies.length,
      titles: copies.map((copy) => copy.year ? `${copy.title} (${copy.year})` : copy.title).join(" · "),
      archiveCsv: libraryCsv(copies),
    }).returning({ id: sales.id }).get();
    for (const copy of copies) db.delete(movies).where(eq(movies.id, copy.id)).run();
    return sale.id;
  }, { behavior: "immediate" });
}

export function saleArchive(id: number): string | null {
  return getDb().select({ csv: sales.archiveCsv }).from(sales).where(eq(sales.id, id)).get()?.csv ?? null;
}

export function undoSale(id: number): number | null {
  const db = getDb();
  return db.transaction(() => {
    const archive = saleArchive(id);
    if (archive === null) return null;
    const count = restoreLibraryCopies(parseLibraryCsv(archive));
    db.delete(sales).where(eq(sales.id, id)).run();
    return count;
  }, { behavior: "immediate" });
}

export function saleInventoryCsv(inventory: SaleCase[]) {
  return serializeCsv([
    "Case", "Copy IDs", "Titles", "Release years", "Format", "IMDb IDs",
    ...EDITION_FIELDS.map(([, , label]) => label),
  ], inventory.map((group) => [
    group.key, group.copies.map((copy) => copy.id).join("; "),
    group.copies.map((copy) => copy.title).join("; "),
    group.copies.map((copy) => copy.year ?? "").join("; "),
    FORMAT_LABELS[group.format], group.copies.map((copy) => copy.imdbId ?? "").join("; "),
    ...EDITION_FIELDS.map(([field]) => group[field]),
  ]));
}

export function salesHistoryCsv(history: SaleSummary[]) {
  return serializeCsv(["Sale ID", "Sold at (UTC)", "Physical cases", "Film entries", "Titles", "Received (CAD)"],
    history.map((sale) => [
      sale.id, sale.soldAt.toISOString(), sale.caseCount, sale.filmCount, sale.titles,
      (sale.proceedsCents / 100).toFixed(2),
    ]));
}
