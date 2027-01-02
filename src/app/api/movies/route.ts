import { isDisposition } from "@/lib/disposition";
import { OmdbUnavailable, AmbiguousTitle, parseImdbTitleReference } from "@/lib/imdb";
import { NextResponse } from "next/server";
import { isSortField } from "@/lib/library-options";
import { requireViewer } from "@/lib/auth";
import { isMediaFormat, parseMediaFormat, type MediaFormat } from "@/lib/format";
import {
  addMovies,
  listMovies,
  type MovieInput,
} from "@/lib/movies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;

  try {
    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q") ?? undefined;
    const formatParam = searchParams.get("format");
    const format =
      formatParam && isMediaFormat(formatParam) ? formatParam : undefined;
    const genre = searchParams.get("genre") ?? undefined;
    const tag = searchParams.get("tag") ?? undefined;
    const watchedParam = searchParams.get("watched");
    const watched =
      watchedParam === "true" ? true : watchedParam === "false" ? false : undefined;

    const sort = searchParams.get("sort");
    const direction = searchParams.get("direction");
    const ownership = searchParams.get("ownership");
    const disposition = searchParams.get("disposition");
    const movies = listMovies({
      query: q, format, genre, tag, watched,
      disposition: isDisposition(disposition) ? disposition : undefined,
      sort: isSortField(sort) ? sort : undefined,
      direction: direction === "desc" ? "desc" : "asc",
      ownership: ownership === "same-format" || ownership === "multiple-formats"
        ? ownership : undefined,
    });
    return NextResponse.json({ movies });
  } catch (error) {
    console.error("list movies failed", error);
    return NextResponse.json(
      { error: "Could not load the movie library." },
      { status: 500 },
    );
  }
}

function parseMovieInputs(body: {
  titles?: unknown;
  movies?: unknown;
}): MovieInput[] | null {
  if (Array.isArray(body.movies)) {
    const items: MovieInput[] = [];
    for (const item of body.movies) {
      if (!item || typeof item !== "object") return null;
      const row = item as { title?: unknown; format?: unknown; imdbId?: unknown };
      if (typeof row.title !== "string") return null;
      const imdbId = typeof row.imdbId === "string" ? parseImdbTitleReference(row.imdbId) : row.imdbId;
      if (row.imdbId != null && (!imdbId || typeof imdbId !== "string")) return null;
      items.push({
        imdbId: imdbId as string | null | undefined,
        title: row.title,
        format: parseMediaFormat(row.format),
      });
    }
    return items;
  }

  if (Array.isArray(body.titles) && body.titles.every((t) => typeof t === "string")) {
    return (body.titles as string[]).map((title) => ({
      title,
      format: "unknown" as MediaFormat,
    }));
  }

  return null;
}

export async function POST(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;

  try {
    const body = (await request.json()) as {
      titles?: unknown;
      movies?: unknown;
      source?: unknown;
      confirmationToken?: unknown;
      keepSelectedIds?: boolean;
    };

    const inputs = parseMovieInputs(body);
    if (!inputs) {
      return NextResponse.json(
        {
          error:
            'Send { movies: [{ title: string, format?: "dvd"|"bluray"|"vhs"|"unknown" }] }.',
        },
        { status: 400 },
      );
    }

    const source = body.source === "manual" ? "manual" : "scan";
    const keepSelectedIds = body.keepSelectedIds === true;
    if (keepSelectedIds && (source !== "scan" || inputs.some(item => !item.imdbId))) {
      return NextResponse.json({ error: "Each selected copy needs an IMDb ID." }, { status: 400 });
    }
    const result = await addMovies(inputs, source, body.confirmationToken, undefined, keepSelectedIds);
    if (result.confirmation) {
      return NextResponse.json({ confirmation: result.confirmation }, { status: 409 });
    }
    const { inserted, skipped } = result;
    return NextResponse.json({
      inserted,
      skipped,
      insertedCount: inserted.length,
      skippedCount: skipped.length,
    });
  } catch (error) {
    if (error instanceof OmdbUnavailable) return NextResponse.json({ error: error.message + " No entries saved." }, { status: 503 });
    if (error instanceof AmbiguousTitle) {
      return NextResponse.json({ ambiguous: error.titles, error: `Choose an IMDb match for ${error.message}. No entries saved yet.` }, { status: 409 });
    }
    console.error("add movies failed", error);
    return NextResponse.json(
      { error: "Could not save movies to the library." },
      { status: 500 },
    );
  }
}
