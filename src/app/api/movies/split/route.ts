import { requireViewer } from "@/lib/auth";
import { isMediaFormat } from "@/lib/format";
import { normalizeTitle } from "@/lib/normalize";
import { addMovies } from "@/lib/movies";

export async function POST(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  const body = await request.json().catch(() => null);
  if (!Array.isArray(body?.titles) || body.titles.length < 2 || body.titles.length > 100 ||
    !body.titles.every((title: unknown) => typeof title === "string" && title.length <= 500 && normalizeTitle(title)) ||
    typeof body.shared !== "boolean" || !isMediaFormat(body.format) ||
    typeof body.expectedTitle !== "string" ||
    (body.existingId !== undefined && (!Number.isSafeInteger(body.existingId) || body.existingId < 1))) {
    return Response.json({ error: "Check the film titles and format." }, { status: 400 });
  }
  try {
    const result = await addMovies(
      body.titles.map((title: string) => ({ title, format: body.format })),
      "scan", body.confirmationToken,
      { existingId: body.existingId, expectedTitle: body.expectedTitle, shared: body.shared },
    );
    if (result.confirmation) return Response.json({ confirmation: result.confirmation }, { status: 409 });
    return Response.json({ ids: result.inserted.map(row => row.id) });
  } catch {
    return Response.json({ error: "Split failed. Refresh and check the original entry before retrying." }, { status: 500 });
  }
}
