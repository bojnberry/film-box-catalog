export function normalizeTitle(title: string): string {
  return title
    .trim()
    .toLowerCase()
    .replace(/['']/g, "'")
    .replace(/[^\w\s'&.:-]/g, "")
    .replace(/\s+/g, " ");
}
