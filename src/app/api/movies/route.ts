import { NextResponse } from "next/server";
import { requireViewer } from "@/lib/auth";
import { addMovies, listMovies } from "@/lib/movies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;

  try {
    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q") ?? undefined;
    const movies = listMovies(q);
    return NextResponse.json({ movies });
  } catch (error) {
    console.error("list movies failed", error);
    return NextResponse.json(
      { error: "Could not load the movie library." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;

  try {
    const body = (await request.json()) as {
      titles?: unknown;
      source?: unknown;
    };

    if (!Array.isArray(body.titles) || body.titles.some((t) => typeof t !== "string")) {
      return NextResponse.json(
        { error: "Send { titles: string[] }." },
        { status: 400 },
      );
    }

    const source = body.source === "manual" ? "manual" : "scan";
    const { inserted, skipped } = addMovies(body.titles, source);

    return NextResponse.json({
      inserted,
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
