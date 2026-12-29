export function normalizeTitle(title: string): string {
  return title
    .trim()
    .toLowerCase()
    .replace(/['']/g, "'")
    .replace(/[^\w\s'&.:-]/g, "")
    .replace(/\s+/g, " ");
}

// Keep the full label in the library. Only strip explicit numbered suffixes for IMDb.
export function physicalTitle(title: string) {
  const match = title.trim().match(/^(.+?)[\s:–—-]+(?:(?:season|series)\s*(\d+)[\s,:–—-]+)?dis[ck]\s*#?(\d+)$/i);
  if (match) return { base: match[1].trim(), season: match[2] ? Number(match[2]) : null, disc: Number(match[3]) };
  const season = title.trim().match(/^(.+?)[\s:–—-]+(?:season|series)\s*(\d+)$/i);
  return { base: season?.[1].trim() ?? title, season: season ? Number(season[2]) : null, disc: null };
}

export function physicalKey(title: string) {
  const { base, season, disc } = physicalTitle(title);
  return JSON.stringify([base, season, disc]);
}
