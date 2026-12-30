import { requireViewer } from "@/lib/auth";
import { OmdbUnavailable, movieChoices, isOmdbConfigured } from "@/lib/imdb";

export async function GET(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  const params = new URL(request.url).searchParams;
  const title = params.get("title")?.trim();
  const year = params.get("year") || "";
  if (!title || title.length > 500 || (year && !/^\d{4}$/.test(year))) {
    return Response.json({ error: "Enter a title and optionally a four-digit year." }, { status: 400 });
  }
  if (!isOmdbConfigured()) return Response.json({ error: "OMDb is not configured. Enter an IMDb ID manually." }, { status: 503 });
  try {
    return Response.json({ matches: await movieChoices(title, year) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof OmdbUnavailable) return Response.json({ error: error.message }, { status: 503 });
    return Response.json({ error: "OMDb search failed. Try again or enter an IMDb ID." }, { status: 502 });
  }
}
