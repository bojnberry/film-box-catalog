function needsSpreadsheetEscape(text: string): boolean {
  return /^[\t\r\n]|^\s*[=+\-@＝＋－＠]/u.test(text.replace(/^'+/, ""));
}

export function restoreCsvText(text: string): string {
  return text.startsWith("'") && needsSpreadsheetEscape(text) ? text.slice(1) : text;
}

function csvCell(value: string | number | null): string {
  const text = String(value ?? "");
  // Keep text from being interpreted as a formula, including when re-exported.
  const safe = needsSpreadsheetEscape(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function serializeCsv(headers: string[], rows: (string | number | null)[][]): string {
  return "\uFEFF" + [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function readCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let state: "start" | "plain" | "quoted" | "closed" = "start";

  function finishCell() {
    row.push(cell);
    cell = "";
    state = "start";
  }

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (state === "quoted") {
      if (char !== '"') cell += char;
      else if (text[index + 1] === '"') {
        cell += '"';
        index++;
      } else state = "closed";
      continue;
    }

    if (char === ",") {
      finishCell();
    } else if (char === "\n" || char === "\r") {
      finishCell();
      if (row.some(Boolean) || row.length > 1) rows.push(row);
      row = [];
      if (char === "\r" && text[index + 1] === "\n") index++;
    } else if (state === "start" && char === '"') {
      state = "quoted";
    } else if (state === "closed" || char === '"') {
      throw new Error(`Invalid CSV quoting in record ${rows.length + 1}.`);
    } else {
      cell += char;
      state = "plain";
    }
  }
  if (state === "quoted") throw new Error(`Unclosed quote in CSV record ${rows.length + 1}.`);
  if (row.length || state !== "start") {
    finishCell();
    rows.push(row);
  }
  return rows;
}
