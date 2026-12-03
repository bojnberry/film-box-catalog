import { serializeCsv } from "./csv";
import { FORMAT_LABELS } from "./format";
import type { MovieListItem } from "./movies";

const headers = [
  "Copy ID", "Title", "Release year", "Format", "Watched", "Watched at (UTC)",
  "Genres", "Tags", "IMDb ID", "IMDb URL", "Source", "Added at (UTC)",
];

export function libraryCsv(movies: MovieListItem[]): string {
  const rows = movies.map((movie) => [
    movie.id, movie.title, movie.year, FORMAT_LABELS[movie.format],
    movie.watched ? "Yes" : "No", movie.watchedAt?.toISOString() ?? null,
    movie.genres.join("; "), movie.tags.join("; "), movie.imdbId, movie.imdbUrl,
    movie.source, movie.createdAt.toISOString(),
  ]);
  return serializeCsv(headers, rows);
}
