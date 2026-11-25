import { NextResponse } from "next/server";
import { requireViewer } from "@/lib/auth";
import { parseBulkAction } from "@/lib/bulk-actions";
import { modifyMovies } from "@/lib/movies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;

  const body = await request.json().catch(() => null) as {
    ids?: unknown;
    action?: unknown;
    confirmationToken?: unknown;
  } | null;
  const ids = body?.ids;
  const action = parseBulkAction(body?.action);
  if (!Array.isArray(ids) || !ids.length || ids.some(
    (id) => !Number.isSafeInteger(id) || id < 1,
  ) || new Set(ids).size !== ids.length || !action ||
    (body?.confirmationToken !== undefined && typeof body.confirmationToken !== "string")) {
    return NextResponse.json(
      { error: "Provide distinct movie IDs and a valid bulk action." },
      { status: 400 },
    );
  }

  try {
    const result = modifyMovies(ids, action, body?.confirmationToken);
    if (result.missing) {
      return NextResponse.json(
        { error: "Some selected copies no longer exist. Refresh the library before retrying." },
        { status: 404 },
      );
    }
    if (result.confirmation) {
      return NextResponse.json({ confirmation: result.confirmation }, { status: 409 });
    }
    return NextResponse.json({ affectedCount: result.affectedCount });
  } catch (error) {
    console.error("bulk movie update failed", error);
    return NextResponse.json(
      { error: "Could not apply the bulk action. No changes were saved." },
      { status: 500 },
    );
  }
}
