import sharp from "sharp";
import { extractTitlesWithGrok } from "./vision";

export async function shelfSections(buffer: Buffer, turnOver: boolean): Promise<Buffer[]> {
  // Materialize EXIF orientation before using pixel coordinates for cropping.
  const upright = await sharp(buffer).autoOrient().rotate(turnOver ? 180 : 0)
    .toBuffer({ resolveWithObject: true });
  const { width, height } = upright.info;
  const count = Math.min(3, height);
  return Promise.all(Array.from({ length: count }, (_, index) => {
    const start = Math.floor(height * index / count);
    const end = Math.floor(height * (index + 1) / count);
    const padding = Math.floor((end - start) * 0.12);
    const top = Math.max(0, start - padding);
    const bottom = Math.min(height, end + padding);
    return sharp(upright.data).extract({ left: 0, top, width, height: bottom - top })
      .jpeg().toBuffer();
  }));
}

export async function scanShelfSections(
  buffer: Buffer,
  turnOver: boolean,
  scan = extractTitlesWithGrok,
) {
  const sections = await shelfSections(buffer, turnOver);
  const results = await Promise.allSettled(sections.map((image, index) => {
    const margin = [
      index > 0 && "the top 11%",
      index < sections.length - 1 && "the bottom 11%",
    ].filter(Boolean).join(" and ");
    return scan({
      buffer: image, mimeType: "image/jpeg", timeoutCapMs: 60_000,
      instruction: margin
        ? `This is one section of an image. Ignore cases whose vertical center is in ${margin} of this section. Those belong to adjacent sections. Read the other spines from top to bottom. Include each distinct physical case once.`
        : "Read the horizontal spines from top to bottom.",
    });
  }));
  const titles = results.flatMap((result) => result.status === "fulfilled" ? result.value : []);
  const incomplete = results.flatMap((result, index) =>
    result.status === "rejected" || !result.value.length ? [index + 1] : [],
  );
  if (incomplete.length === sections.length) {
    const failure = results.find((result) => result.status === "rejected");
    throw new Error(failure
      ? `Grok could not read any section: ${failure.reason instanceof Error ? failure.reason.message : "Vision request failed."}`
      : "Grok returned no cases from any section.");
  }
  return {
    engine: "grok" as const,
    titles,
    warning: incomplete.length
      ? `Grok returned no cases for ${incomplete.length === 1 ? "section" : "sections"} ${incomplete.join(", ")} of ${sections.length}, counted from the top. Some copies may be missing.`
      : undefined,
  };
}
