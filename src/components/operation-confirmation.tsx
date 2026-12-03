"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Confirmation } from "@/lib/confirmation";
import { FORMAT_LABELS, MEDIA_FORMATS } from "@/lib/format";
import type { FormatCounts } from "@/lib/ownership";

export function useOperationConfirmation() {
  const [pending, setPending] = useState<Confirmation | null>(null);
  const complete = useRef<((accepted: boolean) => void) | null>(null);

  useEffect(() => () => {
    complete.current?.(false);
    complete.current = null;
  }, []);

  function confirm(confirmation: Confirmation) {
    return new Promise<boolean>((resolve) => {
      complete.current?.(false);
      complete.current = resolve;
      setPending(confirmation);
    });
  }

  function finish(accepted: boolean) {
    const resolve = complete.current;
    complete.current = null;
    setPending(null);
    resolve?.(accepted);
  }

  return {
    confirm,
    dialog: pending && <ConfirmationDialog confirmation={pending} onFinish={finish} />,
  };
}

function counts(values: FormatCounts) {
  return MEDIA_FORMATS.map((format) => `${FORMAT_LABELS[format]} ${values[format]}`).join(" · ");
}

function ConfirmationDialog({ confirmation, onFinish }: {
  confirmation: Confirmation;
  onFinish: (accepted: boolean) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const deleting = confirmation.deleteCount !== undefined;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    cancelRef.current?.focus();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="operation-confirmation-title"
      onCancel={(event) => {
        event.preventDefault();
        onFinish(false);
      }}
      className="m-auto max-h-[85vh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-xl border border-border bg-card p-5 text-foreground shadow-xl backdrop:bg-scrim/70"
    >
      <h2 id="operation-confirmation-title" className="text-lg font-semibold">
        {deleting ? "Confirm deletion" : "Confirm ownership change"}
      </h2>
      {deleting ? (
        <p className="mt-2">Permanently delete {confirmation.deleteCount} selected copies?</p>
      ) : confirmation.warnings.length ? (
        <>
          <p className="mt-2">
            These changes will add confirmed or possible copies in the same format.
          </p>
          <ul className="mt-3 divide-y divide-border">
            {confirmation.warnings.map((warning, index) => (
              <li key={index} className="space-y-1 py-2 break-words">
                <p>{warning.title} · {warning.additionalCopies} additional {FORMAT_LABELS[warning.format]}</p>
                <p className="text-sm text-muted-foreground">Owned · {counts(warning.confirmed)}</p>
                {Object.values(warning.possible).some(Boolean) && (
                  <p className="text-sm text-muted-foreground">Possible matches · {counts(warning.possible)}</p>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-2">Library ownership changed since you reviewed this operation. Continue?</p>
      )}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button ref={cancelRef} variant="outline" onClick={() => onFinish(false)}>Cancel</Button>
        <Button
          className={deleting ? "bg-danger-button text-danger-foreground hover:bg-danger-hover" :
            "bg-primary text-primary-foreground hover:bg-primary-hover"}
          onClick={() => onFinish(true)}
        >
          {deleting ? "Delete copies" : "Confirm change"}
        </Button>
      </div>
    </dialog>
  );
}
