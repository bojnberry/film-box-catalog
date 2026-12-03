import { FORMAT_LABELS } from "./format";
import type { MovieListItem } from "./movies";

const headers = [
  "Copy ID", "Title", "Release year", "Format", "Watched", "Watched at (UTC)",
  "Genres", "Tags", "IMDb ID", "IMDb URL", "Source", "Added at (UTC)",
];

function csvCell(value: string | number | null): string {
  const text = String(value ?? "");
  // Keep collection text from being interpreted as a spreadsheet formula.
  const safe = /^[\t\r\n]|^\s*[=+\-@＝＋－＠]/u.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function libraryCsv(movies: MovieListItem[]): string {
  const rows = movies.map((movie) => [
    movie.id, movie.title, movie.year, FORMAT_LABELS[movie.format],
    movie.watched ? "Yes" : "No", movie.watchedAt?.toISOString() ?? null,
    movie.genres.join("; "), movie.tags.join("; "), movie.imdbId, movie.imdbUrl,
    movie.source, movie.createdAt.toISOString(),
  ]);
  return "\uFEFF" + [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
