import { isDisposition, type Disposition } from "./disposition";
import { serializeCsv } from "./csv";
import { restoreCsvText } from "./csv-escaping";
import { EDITION_FIELDS, type EditionDetails } from "./edition";
import { FORMAT_LABELS, MEDIA_FORMATS } from "./format";
import { normalizeTitle } from "./normalize";
import type { Movie } from "./schema";
import type { MovieListItem } from "./movies";

const headers = [
  "Copy ID", "Title", "Release year", "Format", "Watched", "Watched at (UTC)",
  "Genres", "Tags", "IMDb ID", "IMDb URL", "Source", "Added at (UTC)",
];

const labelHeaders = ["Genres JSON", "Tags JSON"];

export function libraryCsv(movies: MovieListItem[]): string {
  const rows = movies.map((movie) => [
    movie.id, movie.title, movie.year, FORMAT_LABELS[movie.format],
    movie.watched ? "Yes" : "No", movie.watchedAt?.toISOString() ?? null,
    movie.genres.join("; "), movie.tags.join("; "), movie.imdbId, movie.imdbUrl,
    movie.source, movie.createdAt.toISOString(), JSON.stringify(movie.genres), JSON.stringify(movie.tags),
    ...EDITION_FIELDS.map(([key]) => movie[key]), movie.caseId, movie.disposition ?? "undecided",
  ]);
  return serializeCsv([...headers, ...labelHeaders, ...EDITION_FIELDS.map(([, , label]) => label), "Shared case ID", "Disposition"], rows);
}


function readCsv(input: string): string[][] {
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

export type LibraryCsvCopy = Movie & { genres: string[]; tags: string[] };

export function parseLibraryCsv(text: string): LibraryCsvCopy[] {
  const [header = [], ...rows] = readCsv(text);
  const columns = new Map(header.map((name, index) => [name.trim(), index]));
  if (columns.size !== header.length || headers.some((name) => !columns.has(name))) {
    throw new Error("Use a CSV exported by Movie Box Scanner with its original column headers.");
  }

  const ids = new Set<number>();
  const caseDispositions = new Map<string, Disposition>();
  return rows.map((row, index) => {
    const invalid = (field: string): never => {
      throw new Error(`CSV record ${index + 2} has an invalid ${field}.`);
    };
    if (row.length !== header.length) invalid("column count");
    const cell = (name: string) => restoreCsvText(row[columns.get(name) ?? -1] ?? "");
    const id = Number(cell("Copy ID"));
    if (!/^\d+$/.test(cell("Copy ID")) || !Number.isSafeInteger(id) || id <= 0 || ids.has(id)) {
      invalid("or repeated Copy ID");
    }
    ids.add(id);
    const title = cell("Title");
    const normalizedTitle = normalizeTitle(title);
    if (!normalizedTitle) invalid("title");
    const formatValue = cell("Format").trim().toLowerCase();
    const format = MEDIA_FORMATS.find((value) =>
      value === formatValue || FORMAT_LABELS[value].toLowerCase() === formatValue,
    ) ?? invalid("format");
    const watched = cell("Watched").trim().toLowerCase();
    if (watched !== "yes" && watched !== "no") invalid("watched value");
    const source = cell("Source");
    if (source !== "scan" && source !== "manual") return invalid("source");
    const imdbId = cell("IMDb ID") || null;
    if (imdbId && !/^tt\d+$/.test(imdbId)) invalid("IMDb ID");

    function date(name: string): Date {
      const parsed = new Date(cell(name));
      return Number.isFinite(parsed.getTime()) ? parsed : invalid(name);
    }

    function labels(name: string): string[] {
      const json = cell(`${name} JSON`);
      if (!json) return cell(name).split("; ").filter(Boolean);
      let values: unknown;
      try {
        values = JSON.parse(json);
      } catch {
        return invalid(`${name} JSON value`);
      }
      if (!Array.isArray(values) || !values.every((value) => typeof value === "string" && value.trim())) {
        return invalid(`${name} JSON value`);
      }
      return values;
    }

    const edition = Object.fromEntries(EDITION_FIELDS.map(([key, , label]) =>
      [key, cell(label).trim() || null],
    )) as EditionDetails;
    const caseId = cell("Shared case ID").trim() || null;
    const disposition = cell("Disposition").trim().toLowerCase() || "undecided";
    if (!isDisposition(disposition)) return invalid("disposition");
    if (caseId) {
      if (caseDispositions.has(caseId) && caseDispositions.get(caseId) !== disposition) {
        return invalid("inconsistent shared case disposition");
      }
      caseDispositions.set(caseId, disposition);
    }
    return {
      ...edition, caseId, disposition, id, title, normalizedTitle, format, source, imdbId,
      year: cell("Release year") || null,
      watched: watched === "yes",
      watchedAt: cell("Watched at (UTC)") ? date("Watched at (UTC)") : null,
      createdAt: date("Added at (UTC)"),
      genres: labels("Genres"),
      tags: labels("Tags"),
    };
  });
}
