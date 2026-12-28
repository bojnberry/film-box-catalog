import { requireViewer } from "@/lib/auth";
import { isMediaFormat } from "@/lib/format";
import { listMovies } from "@/lib/movies";
import { recommendMovies } from "@/lib/recommendations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;

  try {
    const params = new URL(request.url).searchParams;
    const watched = params.get("watched");
    const formats = params.getAll("format").filter(isMediaFormat);
    const matches = listMovies({
      watched: watched === "true" ? true : watched === "false" ? false : undefined,
      format: formats.length ? formats : undefined,
      genre: params.get("genre") ?? undefined,
      tag: params.get("tag") ?? undefined,
    });
    const movies = recommendMovies(matches).map(({ id, title, year, format, watched, genres, tags }) => ({
      id, title, year, format, watched, genres, tags,
    }));
    return Response.json({ movies }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("recommendations failed", error);
    return Response.json({ error: "Could not load movie recommendations." }, { status: 500 });
  }
}
