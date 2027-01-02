export const DISPOSITIONS = ["undecided", "keep", "sell"] as const;
export type Disposition = typeof DISPOSITIONS[number];

export const DISPOSITION_LABELS: Record<Disposition, string> = {
  undecided: "Undecided",
  keep: "Keep",
  sell: "Sell",
};

export function isDisposition(value: unknown): value is Disposition {
  return typeof value === "string" && DISPOSITIONS.some((status) => status === value);
}

// CAD cents, without binary floating-point rounding or partially parsed input.
export function parseSaleAmount(value: string): number | null {
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return cents > 0 && cents <= 999999999 ? cents : null;
}

export function formatSaleAmount(cents: number) {
  return new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(cents / 100);
}

export function physicalCaseKey(copy: { id: number; caseId: string | null }) {
  return copy.caseId ? `case:${copy.caseId}` : `copy:${copy.id}`;
}
