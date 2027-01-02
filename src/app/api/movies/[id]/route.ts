import { isDisposition } from "@/lib/disposition";
import { isOmdbConfigured, lookupImdbById, parseImdbTitleReference } from "@/lib/imdb";
import { EDITION_FIELDS, type EditionDetails } from "@/lib/edition";
import { normalizeTitle } from "@/lib/normalize";
import { NextResponse } from "next/server";
import { requireViewer } from "@/lib/auth";
import { isMediaFormat } from "@/lib/format";
import {
  deleteMovie,
  enrichMovieFromImdb,
  getMovie,
  patchMovie,
} from "@/lib/movies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;

  try {
    const { id: rawId } = await context.params;
    const id = Number.parseInt(rawId, 10);
    if (!Number.isFinite(id) || id < 1) {
      return NextResponse.json({ error: "Invalid movie id." }, { status: 400 });
    }

    let movie = getMovie(id);
    if (!movie) {
      return NextResponse.json({ error: "Movie not found." }, { status: 404 });
    }

    const enrich = new URL(request.url).searchParams.get("enrich") !== "0";
    if (enrich && (!movie.imdbId || movie.genres.length === 0)) {
      try {
        movie = (await enrichMovieFromImdb(id)) ?? movie;
      } catch (error) {
        console.error("enrich on get failed", error);
      }
    }

    return NextResponse.json({ movie });
  } catch (error) {
    console.error("get movie failed", error);
    return NextResponse.json(
      { error: "Could not load that movie." },
      { status: 500 },
    );
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;

  try {
    const { id: rawId } = await context.params;
    const id = Number.parseInt(rawId, 10);
    if (!Number.isFinite(id) || id < 1) {
      return NextResponse.json({ error: "Invalid movie id." }, { status: 400 });
    }

    const body = (await request.json()) as Partial<Record<keyof EditionDetails, unknown>> & {
      title?: unknown;
      imdbId?: unknown;
      format?: unknown;
      watched?: unknown;
      watchedAt?: unknown;
      tags?: unknown;
      genres?: unknown;
      confirmationToken?: unknown;
      disposition?: unknown;
    };

    if (body.disposition !== undefined && !isDisposition(body.disposition)) {
      return NextResponse.json({ error: "Choose Keep, Sell, or Undecided." }, { status: 400 });
    }
    const title = body.title;
    if (title !== undefined && (typeof title !== "string" || !normalizeTitle(title))) {
      return NextResponse.json({ error: "Enter a valid title." }, { status: 400 });
    }
    if (body.format !== undefined && !isMediaFormat(body.format)) {
      return NextResponse.json(
        { error: 'format must be "dvd"|"bluray"|"vhs"|"unknown".' },
        { status: 400 },
      );
    }
    if (body.watched !== undefined && typeof body.watched !== "boolean") {
      return NextResponse.json(
        { error: "watched must be a boolean." },
        { status: 400 },
      );
    }
    if (
      body.watchedAt !== undefined &&
      body.watchedAt !== null &&
      typeof body.watchedAt !== "string"
    ) {
      return NextResponse.json(
        { error: "watchedAt must be an ISO date string or null." },
        { status: 400 },
      );
    }
    if (
      body.tags !== undefined &&
      (!Array.isArray(body.tags) || body.tags.some((t) => typeof t !== "string"))
    ) {
      return NextResponse.json(
        { error: "tags must be a string array." },
        { status: 400 },
      );
    }
    if (
      body.genres !== undefined &&
      (!Array.isArray(body.genres) ||
        body.genres.some((t) => typeof t !== "string"))
    ) {
      return NextResponse.json(
        { error: "genres must be a string array." },
        { status: 400 },
      );
    }

    const edition: Partial<EditionDetails> = {};
    for (const [key, , label] of EDITION_FIELDS) {
      const value = body[key];
      if (value === undefined) continue;
      if (value !== null && typeof value !== "string") {
        return NextResponse.json({ error: `${label} must be text or null.` }, { status: 400 });
      }
      edition[key] = value;
    }

    let imdbId: string | undefined;
    if (body.imdbId !== undefined) {
      imdbId = typeof body.imdbId === "string" ? parseImdbTitleReference(body.imdbId) ?? undefined : undefined;
      if (!imdbId) {
        return NextResponse.json({ error: "Enter an IMDb title URL or an ID such as tt0117998." }, { status: 400 });
      }
    }

    if (imdbId && !isOmdbConfigured() && getMovie(id)?.imdbId) {
      return NextResponse.json({ error: "Configure OMDb to refresh a linked film. Your entry is unchanged." }, { status: 503 });
    }
    const refresh = imdbId && isOmdbConfigured()
      ? await lookupImdbById(imdbId).catch(() => null) : undefined;
    if (refresh === null) {
      return NextResponse.json({ error: "OMDb could not verify that ID. Your entry is unchanged." }, { status: 422 });
    }
    const result = patchMovie(id, {
      ...edition,
      disposition: isDisposition(body.disposition) ? body.disposition : undefined,
      imdbId,
      title,
      format: isMediaFormat(body.format) ? body.format : undefined,
      watched: typeof body.watched === "boolean" ? body.watched : undefined,
      watchedAt:
        body.watchedAt === undefined
          ? undefined
          : (body.watchedAt as string | null),
      tags: Array.isArray(body.tags) ? (body.tags as string[]) : undefined,
      genres: Array.isArray(body.genres) ? (body.genres as string[]) : undefined,
    }, body.confirmationToken, refresh);

    if (!result) {
      return NextResponse.json(
        { error: "Could not update movie (missing or conflict)." },
        { status: 409 },
      );
    }

    if (result.confirmation) {
      return NextResponse.json({ confirmation: result.confirmation }, { status: 409 });
    }
    return NextResponse.json({ movie: result.movie });
  } catch (error) {
    console.error("update movie failed", error);
    return NextResponse.json(
      { error: "Could not update that movie." },
      { status: 500 },
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;

  try {
    const { id: rawId } = await context.params;
    const id = Number.parseInt(rawId, 10);
    if (!Number.isFinite(id) || id < 1) {
      return NextResponse.json({ error: "Invalid movie id." }, { status: 400 });
    }

    const deleted = deleteMovie(id);
    if (!deleted) {
      return NextResponse.json({ error: "Movie not found." }, { status: 404 });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("delete movie failed", error);
    return NextResponse.json(
      { error: "Could not delete that movie." },
      { status: 500 },
    );
  }
}
