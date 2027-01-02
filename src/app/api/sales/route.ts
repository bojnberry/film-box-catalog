import { requireViewer } from "@/lib/auth";
import { recordSale, SaleConflict, salesDashboard } from "@/lib/sales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  try {
    return Response.json(salesDashboard(), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("sales dashboard failed", error);
    return Response.json({ error: "Could not load the selling list." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;

  const body = await request.json().catch(() => null) as { ids?: unknown; proceedsCents?: unknown } | null;
  const { ids, proceedsCents } = body ?? {};
  if (!Array.isArray(ids) || !ids.length || ids.some((id) => !Number.isSafeInteger(id) || id <= 0) ||
    new Set(ids).size !== ids.length || typeof proceedsCents !== "number" ||
    !Number.isSafeInteger(proceedsCents) || proceedsCents <= 0 || proceedsCents > 999999999) {
    return Response.json({ error: "Select copies and enter a positive CAD amount with at most two decimal places." }, { status: 400 });
  }

  try {
    return Response.json({ saleId: recordSale(ids, proceedsCents) }, { status: 201 });
  } catch (error) {
    if (error instanceof SaleConflict) return Response.json({ error: error.message }, { status: 409 });
    console.error("record sale failed", error);
    return Response.json({ error: "Could not record the sale. No copies were removed." }, { status: 500 });
  }
}
