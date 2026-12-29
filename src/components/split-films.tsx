"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useOperationConfirmation } from "@/components/operation-confirmation";
import { confirmedRequest } from "@/lib/confirmed-request";
import { FORMAT_LABELS, type MediaFormat } from "@/lib/format";
import { normalizeTitle } from "@/lib/normalize";

export function SplitFilms({ title, format, existingId, disabled, onSaved }: {
  title: string;
  format: MediaFormat;
  existingId?: number;
  disabled: boolean;
  onSaved: (ids: number[]) => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const { confirm, dialog } = useOperationConfirmation();
  const [text, setText] = useState("");
  const [shared, setShared] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const titles = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const valid = titles.length >= 2 && titles.length <= 100 &&
    titles.every(value => value.length <= 500 && normalizeTitle(value));

  async function save() {
    if (busy || !valid || shared === null) return;
    setBusy(true);
    setError("");
    try {
      const result = await confirmedRequest<{ ids: number[] }>("/api/movies/split", "POST",
        { titles, shared, existingId, expectedTitle: title, format }, confirm);
      if (!result) return;
      modal.current?.close();
      onSaved(result.ids);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to split this item.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button type="button" variant="outline" disabled={disabled} onClick={() => {
        setText(title);
        setShared(null);
        setError("");
        modal.current?.showModal();
      }}>Split into films</Button>
      <dialog ref={modal} aria-label="Split into films" onCancel={e => { if (busy) e.preventDefault(); }}
        className="m-auto max-h-[90dvh] w-[92vw] max-w-lg overflow-y-auto rounded-xl border border-border bg-card p-5 text-foreground backdrop:bg-scrim/70">
        <h2 className="text-xl font-semibold">Split into films · {FORMAT_LABELS[format]}</h2>
        <p className="my-2 text-sm">Enter one title per line. Keep slashes that belong in a title.</p>
        <textarea aria-label="Film titles" rows={5} disabled={busy} value={text}
          className="w-full rounded border border-border bg-background p-3 text-base"
          onChange={e => setText(e.target.value)} />
        <fieldset disabled={busy} className="my-3 space-y-2">
          <legend>How are they packaged?</legend>
          {[false, true].map(choice => (
            <label key={String(choice)} className="flex items-center gap-2 rounded-lg border border-border p-3">
              <input type="radio" name="packaging" checked={shared === choice} onChange={() => setShared(choice)} />
              {choice ? "One multi-film case" : "Separate cases"}
            </label>
          ))}
        </fieldset>
        <p className="text-sm text-muted-foreground">
          {existingId
            ? "The first film keeps the original entry, tags and watched history. IMDb links and genres are looked up again for each film. Edition details stay with the first case."
            : "This saves only these films now. Other rows stay in review."}
          {shared && " Format and edition details are shared across this case."}
        </p>
        {error && <p role="alert">{error}</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => modal.current?.close()}>Cancel</Button>
          <Button type="button" disabled={!valid || shared === null || busy} onClick={save}>
            {busy ? "Saving…" : valid && shared !== null
              ? `Save ${titles.length} films · ${shared ? "1 case" : titles.length + " cases"}`
              : "Save films"}
          </Button>
        </div>
      </dialog>
      {dialog}
    </>
  );
}
