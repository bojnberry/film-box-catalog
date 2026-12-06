import { needsSpreadsheetEscape } from "./csv-escaping";

function csvCell(value: string | number | null): string {
  const text = String(value ?? "");
  // Keep text from being interpreted as a formula, including when re-exported.
  const safe = needsSpreadsheetEscape(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function serializeCsv(headers: string[], rows: (string | number | null)[][]): string {
  return "\uFEFF" + [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
