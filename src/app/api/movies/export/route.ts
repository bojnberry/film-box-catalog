import { requireViewer } from "@/lib/auth";
import { libraryCsv } from "@/lib/library-csv";
import { listMovies } from "@/lib/movies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;

  try {
    return new Response(libraryCsv(listMovies()), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="movie-box-library.csv"',
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("export movies failed", error);
    return Response.json({ error: "Could not export the movie library." }, { status: 500 });
  }
}
