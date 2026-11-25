import { FORMAT_LABELS, MEDIA_FORMATS } from "./format";
import type { Confirmation } from "./confirmation";

function confirmationText(confirmation: Confirmation) {
  if (confirmation.deleteCount !== undefined) {
    return `Permanently delete ${confirmation.deleteCount} selected copies?`;
  }
  if (!confirmation.warnings.length) {
    return "Library ownership changed since you reviewed this operation. Continue?";
  }
  const counts = (values: Confirmation["warnings"][number]["confirmed"]) =>
    MEDIA_FORMATS.map((format) => `${FORMAT_LABELS[format]} ${values[format]}`).join(", ");

  return [
    "This change will add possible or confirmed same-format copies.",
    ...confirmation.warnings.map((warning) => [
      `${warning.title} — ${warning.additionalCopies} additional ${FORMAT_LABELS[warning.format]}`,
      `Owned: ${counts(warning.confirmed)}`,
      ...Object.values(warning.possible).some(Boolean)
        ? [`Possible matches: ${counts(warning.possible)}`]
        : [],
    ].join("\n")),
    "Continue?",
  ].join("\n\n");
}

export async function confirmedRequest<T>(
  url: string,
  method: "POST" | "PATCH",
  body: object,
): Promise<T | null> {
  let confirmationToken: string | undefined;
  for (;;) {
    const response = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, confirmationToken }),
    });
    const data = await response.json() as T & {
      error?: string;
      confirmation?: Confirmation;
    };
    if (response.status === 409 && data.confirmation) {
      if (!window.confirm(confirmationText(data.confirmation))) return null;
      confirmationToken = data.confirmation.token;
    } else {
      if (!response.ok) throw new Error(data.error || "Could not save changes.");
      return data;
    }
  }
}
