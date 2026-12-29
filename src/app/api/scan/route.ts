import { NextResponse } from "next/server";
import { requireViewer } from "@/lib/auth";
import { extractTitlesFromImage } from "@/lib/extract";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

export async function POST(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;

  try {
    const formData = await request.formData();
    const file = formData.get("image");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Upload an image file under the field name \"image\"." },
        { status: 400 },
      );
    }

    if (!ALLOWED_TYPES.has(file.type)) {
      return NextResponse.json(
        { error: "Use a JPEG, PNG, WebP, or GIF image." },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.byteLength === 0) {
      return NextResponse.json({ error: "The image file is empty." }, { status: 400 });
    }

    if (buffer.byteLength > 12 * 1024 * 1024) {
      return NextResponse.json(
        { error: "Image must be 12MB or smaller." },
        { status: 400 },
      );
    }

    const provider = formData.get("provider") ?? (process.env.OPENAI_API_KEY?.trim() ? "openai" : "auto");
    if (provider !== "auto" && provider !== "grok" && provider !== "openai" && provider !== "ollama") {
      return NextResponse.json({ error: "Invalid scan provider." }, { status: 400 });
    }
    const result = await extractTitlesFromImage({
      provider,
      buffer,
      mimeType: file.type || "image/jpeg",
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error("scan failed", error);
    const message =
      error instanceof Error && error.message
        ? error.message
        : "Could not read movie titles from that image.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
