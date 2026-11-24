import { NextResponse } from "next/server";
import { requireViewer } from "@/lib/auth";
import { isMediaFormat } from "@/lib/format";
import { deleteMovie, updateMovieFormat } from "@/lib/movies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

    const body = (await request.json()) as { format?: unknown };
    if (!isMediaFormat(body.format)) {
      return NextResponse.json(
        { error: 'Send { format: "dvd"|"bluray"|"vhs"|"unknown" }.' },
        { status: 400 },
      );
    }

    const movie = updateMovieFormat(id, body.format);
    if (!movie) {
      return NextResponse.json(
        { error: "Could not update format (movie missing or duplicate)." },
        { status: 409 },
      );
    }

    return NextResponse.json({ movie });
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
