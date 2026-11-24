import { NextResponse } from "next/server";
import { requireViewer } from "@/lib/auth";
import { isMediaFormat, parseMediaFormat, type MediaFormat } from "@/lib/format";
import {
  addMovies,
  enrichMoviesFromImdb,
  getMovie,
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

    const movies = listMovies({ query: q, format, genre, tag, watched });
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
      const row = item as { title?: unknown; format?: unknown };
      if (typeof row.title !== "string") return null;
      items.push({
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
    const { inserted, skipped } = addMovies(inputs, source);

    // Best-effort IMDb/genre enrichment (needs OMDB_API_KEY)
    await enrichMoviesFromImdb(inserted.map((m) => m.id));

    return NextResponse.json({
      inserted: inserted
        .map((row) => getMovie(row.id))
        .filter((m): m is NonNullable<typeof m> => Boolean(m)),
      skipped,
      insertedCount: inserted.length,
      skippedCount: skipped.length,
    });
  } catch (error) {
    console.error("add movies failed", error);
    return NextResponse.json(
      { error: "Could not save movies to the library." },
      { status: 500 },
    );
  }
}
