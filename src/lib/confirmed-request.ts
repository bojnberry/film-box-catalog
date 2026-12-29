import type { Confirmation } from "./confirmation";

export async function confirmedRequest<T>(
  url: string,
  method: "POST" | "PATCH",
  body: object,
  confirm: (confirmation: Confirmation) => Promise<boolean>,
  onAmbiguous?: (titles: string[], message: string) => void,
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
      ambiguous?: string[];
      confirmation?: Confirmation;
    };
    if (response.status === 409 && data.confirmation) {
      if (!(await confirm(data.confirmation))) return null;
      confirmationToken = data.confirmation.token;
    } else {
      if (response.status === 409 && onAmbiguous && Array.isArray(data.ambiguous)
        && data.ambiguous.length && data.ambiguous.every(title => typeof title === "string")) {
        onAmbiguous(data.ambiguous, data.error || "Choose an IMDb match before saving.");
        return null;
      }
      if (!response.ok) throw new Error(data.error || "Could not save changes.");
      return data;
    }
  }
}
