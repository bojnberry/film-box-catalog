import { matchingFilm, type FilmIdentity } from "./ownership";

export const SHORTLIST_SIZE = 3;

export function recommendMovies<T extends FilmIdentity>(movies: readonly T[], random = Math.random): T[] {
  const remaining = [...movies];
  const shortlist: T[] = [];

  while (remaining.length && shortlist.length < SHORTLIST_SIZE) {
    const index = Math.floor(random() * remaining.length);
    const candidate = remaining[index];
    remaining[index] = remaining[remaining.length - 1];
    remaining.pop();

    // Copies of the same film should not occupy multiple shortlist slots.
    if (!shortlist.some((movie) => matchingFilm(movie, candidate) !== "different")) {
      shortlist.push(candidate);
    }
  }

  return shortlist;
}
