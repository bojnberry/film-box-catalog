function csvCell(value: string | number | null): string {
  const text = String(value ?? "");
  // Keep collection text from being interpreted as a spreadsheet formula.
  const safe = /^[\t\r\n]|^\s*[=+\-@＝＋－＠]/u.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function serializeCsv(headers: string[], rows: (string | number | null)[][]): string {
  return "\uFEFF" + [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
