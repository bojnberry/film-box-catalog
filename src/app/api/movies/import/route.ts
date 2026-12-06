import { requireViewer } from "@/lib/auth";
import { parseLibraryCsv } from "@/lib/library-csv";
import { restoreLibraryCopies } from "@/lib/movies";

export const runtime = "nodejs";
const MAX_CSV_BYTES = 10 * 1024 * 1024;

export async function POST(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;

  if (Number(request.headers.get("Content-Length")) > MAX_CSV_BYTES) {
    return Response.json({ error: "Choose a CSV file no larger than 10 MB." }, { status: 413 });
  }

  let copies;
  try {
    const bytes = await request.arrayBuffer();
    if (bytes.byteLength > MAX_CSV_BYTES) {
      return Response.json({ error: "Choose a CSV file no larger than 10 MB." }, { status: 413 });
    }
    copies = parseLibraryCsv(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (error) {
    return Response.json({
      error: error instanceof Error ? error.message : "Could not read the CSV file.",
    }, { status: 400 });
  }

  try {
    return Response.json({ importedCount: restoreLibraryCopies(copies) });
  } catch (error) {
    console.error("restore library CSV failed", error);
    return Response.json({ error: "Could not import the CSV. No copies were added." }, { status: 500 });
  }
}
