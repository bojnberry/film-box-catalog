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
  if (!isOmdbConfigured()) {
    return Response.json({ error: "Configure OMDb to load credits." }, { status: 503 });
  }
  if (request.headers.get("content-type") !== "application/json") {
    return Response.json({ error: "Expected JSON." }, { status: 415 });
  }
  const body = await request.json().catch(() => null);
  if (typeof body?.after !== "string" || (body.after && !/^tt\d+$/.test(body.after))) {
    return Response.json({ error: "Invalid credit batch." }, { status: 400 });
  }
  try {
    const next = await loadMissingCredits(request.signal, body.after);
    return Response.json({ stats: collectionStatistics(), next });
  } catch {
    return Response.json({ error: "Could not load credits from OMDb." }, { status: 502 });
  }
}
