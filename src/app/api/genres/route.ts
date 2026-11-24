import { NextResponse } from "next/server";
import { requireViewer } from "@/lib/auth";
import { listGenres } from "@/lib/movies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;

  try {
    const genres = listGenres();
    return NextResponse.json({
      genres: genres.map((g) => ({ id: g.id, name: g.name })),
    });
  } catch (error) {
    console.error("list genres failed", error);
    return NextResponse.json(
      { error: "Could not load genres." },
      { status: 500 },
    );
  }
}
