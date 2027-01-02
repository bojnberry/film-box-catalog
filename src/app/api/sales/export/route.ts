import { requireViewer } from "@/lib/auth";
import { saleInventoryCsv, salesDashboard, salesHistoryCsv } from "@/lib/sales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  try {
    const history = new URL(request.url).searchParams.get("kind") === "history";
    const data = salesDashboard();
    const csv = history ? salesHistoryCsv(data.history) : saleInventoryCsv(data.inventory);
    return new Response(csv, { headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="movie-box-${history ? "sales-history" : "for-sale"}.csv"`,
      "Cache-Control": "private, no-store",
    }});
  } catch (error) {
    console.error("sales export failed", error);
    return Response.json({ error: "Could not export sales." }, { status: 500 });
  }
}
