import type { Confirmation } from "./confirmation";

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
      confirmation?: Confirmation;
    };
    if (response.status === 409 && data.confirmation) {
      if (!(await confirm(data.confirmation))) return null;
      confirmationToken = data.confirmation.token;
    } else {
      if (!response.ok) throw new Error(data.error || "Could not save changes.");
      return data;
    }
  }
}
