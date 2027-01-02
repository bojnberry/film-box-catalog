import { requireViewer } from "@/lib/auth";
import { saleArchive, undoSale } from "@/lib/sales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return Response.json({ error: "Invalid sale ID." }, { status: 400 });
  try {
    const csv = saleArchive(id);
    if (csv === null) return Response.json({ error: "Sale not found." }, { status: 404 });
    return new Response(csv, { headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="movie-box-sale-${id}-archive.csv"`,
      "Cache-Control": "private, no-store",
    }});
  } catch (error) {
    console.error("sale archive failed", error);
    return Response.json({ error: "Could not load the sale archive." }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: Context) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return Response.json({ error: "Invalid sale ID." }, { status: 400 });
  try {
    const restoredCount = undoSale(id);
    if (restoredCount === null) return Response.json({ error: "Sale not found." }, { status: 404 });
    return Response.json({ restoredCount });
  } catch (error) {
    console.error("undo sale failed", error);
    return Response.json({ error: "Could not undo the sale. No changes were saved." }, { status: 500 });
  }
}
