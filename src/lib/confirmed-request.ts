import type { Confirmation } from "./confirmation";

export class MatchRequired extends Error {
  titles: string[];
  constructor(message: string, titles: string[]) {
    super(message);
    this.titles = titles;
  }
}

export async function confirmedRequest<T>(
  url: string,
  method: "POST" | "PATCH",
  body: object,
  confirm: (confirmation: Confirmation) => Promise<boolean>,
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
      if (response.status === 409 && data.ambiguous) throw new MatchRequired(data.error ?? "Choose a match", data.ambiguous);
      if (!response.ok) throw new Error(data.error || "Could not save changes.");
      return data;
    }
  }
}
