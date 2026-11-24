import { NextResponse } from "next/server";
import { requireViewer } from "@/lib/auth";
import { listTags } from "@/lib/movies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;

  try {
    const tags = listTags();
    return NextResponse.json({
      tags: tags.map((t) => ({ id: t.id, name: t.name })),
    });
  } catch (error) {
    console.error("list tags failed", error);
    return NextResponse.json(
      { error: "Could not load tags." },
      { status: 500 },
    );
  }
}
