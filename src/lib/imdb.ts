export type ImdbLookup = {
  imdbId: string;
  imdbUrl: string;
  title: string;
  year: string | null;
  genres: string[];
  credits?: { actors: string[]; directors: string[] };
};

type OmdbSearchHit = {
  Title?: string;
  Year?: string;
  imdbID?: string;
  Type?: string;
  Poster?: string;
};

type OmdbDetail = {
  Response?: string;
  Error?: string;
  Title?: string;
  Year?: string;
  imdbID?: string;
  Genre?: string;
  Actors?: string;
  Director?: string;
};

function omdbKey(): string | undefined {
  return process.env.OMDB_API_KEY?.trim() || undefined;
}

export function imdbUrlFor(imdbId: string): string {
  return `https://www.imdb.com/title/${imdbId}/`;
}

export function parseImdbTitleReference(value: string): string | null {
  const input = value.trim();
  if (/^tt\d+$/i.test(input)) return input.toLowerCase();
  try {
    const url = new URL(input);
    if (!["http:", "https:"].includes(url.protocol) ||
      !["imdb.com", "www.imdb.com", "m.imdb.com"].includes(url.hostname) ||
      url.username || url.password || url.port) return null;
    return url.pathname.match(/^\/title\/(tt\d+)(?:\/|$)/i)?.[1].toLowerCase() ?? null;
  } catch {
    return null;
  }
}

async function omdbGet(params: Record<string, string>): Promise<OmdbDetail & {
  Search?: OmdbSearchHit[];
}> {
  const key = omdbKey();
  if (!key) {
    throw new Error("OMDB_API_KEY is not set");
  }
  const url = new URL("https://www.omdbapi.com/");
  url.searchParams.set("apikey", key);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (!res.ok) {
    throw new Error(`OMDb request failed (${res.status})`);
  }
  return (await res.json()) as OmdbDetail & { Search?: OmdbSearchHit[] };
}

function parseList(field: string | undefined): string[] {
  if (!field) return [];
  return field
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value && value !== "N/A");
}

function parseCredits(detail: OmdbDetail) {
  if (!detail.Actors && !detail.Director) return undefined;
  return { actors: parseList(detail.Actors), directors: parseList(detail.Director) };
}

export async function lookupImdbById(imdbId: string): Promise<ImdbLookup | null> {
  if (!omdbKey()) return null;
  const detail = await omdbGet({ i: imdbId, plot: "short" });
  if (detail.Response === "False" && /limit|quota|api key/i.test(detail.Error ?? "")) {
    throw new Error("OMDb lookup unavailable");
  }
  if (detail.Response === "False" || detail.imdbID !== imdbId) return null;
  return {
    imdbId,
    imdbUrl: imdbUrlFor(imdbId),
    title: detail.Title ?? "",
    year: detail.Year && detail.Year !== "N/A" ? detail.Year : null,
    genres: parseList(detail.Genre),
    credits: parseCredits(detail),
  };
}

export function isOmdbConfigured(): boolean {
  return Boolean(omdbKey());
}

function titleQuery(title: string) {
  const year = title.match(/\s*\(((?:18|19|20)\d{2})\)\s*$/);
  return { text: (year ? title.slice(0, year.index) : title).trim(), year: year?.[1] };
}

function exactHits(hits: OmdbSearchHit[], text: string) {
  return hits.filter(hit => hit.imdbID && hit.Title?.trim().toLowerCase() === text.toLowerCase());
}

export class AmbiguousTitle extends Error {
  titles: string[];
  constructor(titles: string[]) {
    super(titles.join(", "));
    this.titles = titles;
  }
}

export async function movieChoices(title: string, year: string) {
  const { text } = titleQuery(title);
  const search = await omdbGet({ s: text, type: "movie", ...(year ? { y: year } : {}) });
  if (search.Error && /limit|quota|api key/i.test(search.Error)) throw new Error("OMDb unavailable");
  const hits = search.Search ?? [];
  const exact = exactHits(hits, text);
  return Promise.all((exact.length ? exact : hits).flatMap(hit => {
    const id = hit.imdbID;
    if (!id || !/^tt\d+$/.test(id)) return [];
    return [lookupImdbById(id).catch(() => null).then(detail => ({
      id, title: hit.Title ?? text, year: hit.Year ?? detail?.year ?? "",
      poster: hit.Poster?.startsWith("https://") ? hit.Poster : null,
      director: detail?.credits?.directors.join(", ") ?? "",
    }))];
  }));
}

/** Look up a title on OMDb (IMDb data). Returns null when not found. */
export async function lookupImdbByTitle(
  title: string, flagAmbiguous = false,
): Promise<ImdbLookup | null> {
  if (!omdbKey()) return null;

  const { text: cleaned, year } = titleQuery(title);
  if (!cleaned) return null;

  const search = await omdbGet({ s: cleaned, type: "movie", ...(year ? { y: year } : {}) });
  const hits = Array.isArray(search.Search) ? search.Search : [];
  const matches = exactHits(hits, cleaned);
  if (hits.length && !matches.length) return null;
  if (matches.length > 1) {
    if (flagAmbiguous) throw new AmbiguousTitle([title]);
    return null;
  }
  const best = matches[0];
  const imdbId = best?.imdbID;
  if (!imdbId) {
    // Direct title match fallback
    const direct = await omdbGet({ t: cleaned, type: "movie", ...(year ? { y: year } : {}) });
    if (direct.Response === "False" || !direct.imdbID) return null;
    return {
      imdbId: direct.imdbID,
      imdbUrl: imdbUrlFor(direct.imdbID),
      title: direct.Title ?? cleaned,
      year: direct.Year && direct.Year !== "N/A" ? direct.Year : null,
      genres: parseList(direct.Genre),
      credits: parseCredits(direct),
    };
  }

  const detail = await omdbGet({ i: imdbId, plot: "short" });
  if (detail.Response === "False" || !detail.imdbID) {
    return {
      imdbId,
      imdbUrl: imdbUrlFor(imdbId),
      title: best?.Title ?? cleaned,
      year: best?.Year && best.Year !== "N/A" ? best.Year : null,
      genres: [],
    };
  }

  return {
    imdbId: detail.imdbID,
    imdbUrl: imdbUrlFor(detail.imdbID),
    title: detail.Title ?? cleaned,
    year: detail.Year && detail.Year !== "N/A" ? detail.Year : null,
    genres: parseList(detail.Genre),
    credits: parseCredits(detail),
  };
}
