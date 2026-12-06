export function needsSpreadsheetEscape(text: string): boolean {
  return /^[\t\r\n]|^\s*[=+\-@＝＋－＠]/u.test(text.replace(/^'+/, ""));
}

export function restoreCsvText(text: string): string {
  return text.startsWith("'") && needsSpreadsheetEscape(text) ? text.slice(1) : text;
}
