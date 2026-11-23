import { NextResponse } from "next/server";
import { requireViewer } from "@/lib/auth";
import { deleteMovie } from "@/lib/movies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
