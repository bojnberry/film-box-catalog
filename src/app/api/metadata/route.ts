import { requireViewer } from "@/lib/auth";
import { configure, dashboard, decide } from "@/lib/omdb-worker";
import { OmdbUnavailable, parseImdbTitleReference } from "@/lib/imdb";

export const runtime = "nodejs";
function status() {
  return Response.json(dashboard(), { headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  return status();
}

export async function POST(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  if (request.headers.get("content-type") !== "application/json") return new Response(null,{ status: 415 });
  const body = await request.json().catch(() => null);
  try {
    if (body?.action === "decide") {
      const row = body.item;
      const id = typeof body.replacement === "string" ? parseImdbTitleReference(body.replacement) : null;
      if (!Number.isSafeInteger(row?.id) || !["fill","check"].includes(row.kind) ||
        (body.replacement !== null && !id)) return Response.json({error:"Invalid choice."},{status:400});
      await decide(row,id);
    } else if (["pause","start","audit"].includes(body?.action)) configure(body.action);
    else return new Response(null,{status:400});
    return status();
  } catch (error) {
    return Response.json({ error: error instanceof OmdbUnavailable ? error.message :
      "Could not confirm this choice. Refresh and check the IMDb ID." },{ status:409 });
  }
}
