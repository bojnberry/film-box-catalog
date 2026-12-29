import { hasTmdb, loadCast } from "@/lib/tmdb";
import { requireViewer } from "@/lib/auth";
import { collectionStatistics } from "@/lib/statistics";
import { loadMissingCredits } from "@/lib/credits";
import { isOmdbConfigured } from "@/lib/imdb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;

  try {
    return Response.json(collectionStatistics(), { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ error: "Could not load library statistics." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  if (request.headers.get("content-type") !== "application/json") {
    return Response.json({ error: "Expected JSON." }, { status: 415 });
  }
  const body = await request.json().catch(() => null);
  if (typeof body?.after !== "string" || (body.after && !/^tt\d+$/.test(body.after))) {
    return Response.json({ error: "Invalid credit batch." }, { status: 400 });
  }
  const cast = body.provider === "tmdb";
  if (cast ? !hasTmdb() : !isOmdbConfigured()) {
    return Response.json({ error: "Configure the selected provider." }, { status: 503 });
  }
  try {
    const next = await (cast ? loadCast : loadMissingCredits)(request.signal, body.after);
    if (next) return Response.json({ next });
    return Response.json({ stats: collectionStatistics(), next });
  } catch {
    return Response.json({ error: "Could not load credits." }, { status: 502 });
  }
}
