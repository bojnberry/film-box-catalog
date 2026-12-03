import { requireViewer } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { isMediaFormat } from "@/lib/format";
import { compareScan } from "@/lib/scan-review";
import { movies } from "@/lib/schema";
import type { ScannedTitle } from "@/lib/scan-types";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;

  const entries: unknown = await request.json().catch(() => null);
  if (!Array.isArray(entries) || !entries.every((entry) =>
    entry && typeof entry.title === "string" && isMediaFormat(entry.format),
  )) {
    return Response.json({ error: "Provide titles and media formats to compare." }, { status: 400 });
  }

  try {
    const copies = getDb().select({
      id: movies.id,
      title: movies.title,
      normalizedTitle: movies.normalizedTitle,
      imdbId: movies.imdbId,
      year: movies.year,
      format: movies.format,
    }).from(movies).all();
    return Response.json({ comparisons: compareScan(entries as ScannedTitle[], copies) });
  } catch (error) {
    console.error("scan comparison failed", error);
    return Response.json({ error: "Could not compare this scan with the library." }, { status: 500 });
  }
}
