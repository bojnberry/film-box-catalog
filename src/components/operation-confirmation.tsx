"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Confirmation } from "@/lib/confirmation";
import { FORMAT_LABELS, MEDIA_FORMATS } from "@/lib/format";
import type { FormatCounts } from "@/lib/ownership";

type Pending = Confirmation & { scanCount?: number };

function copyLabel(n: number) {
  return n === 1 ? "1 copy" : `${n} copies`;
}

function actionLabel({ scanCount, deleteCount, warnings }: Pending) {
  if (deleteCount !== undefined) return "Delete copies";
  if (!scanCount) return "Save changes";
  const [item] = warnings;
  if (warnings.length === 1 && item && !item.possible[item.format]) {
    if (scanCount === 1 && item.confirmed[item.format]) return "Add another copy";
    if (scanCount === 2 && item.additionalCopies === 2 && !item.confirmed[item.format]) {
      return "Keep both copies";
    }
  }
  return scanCount === 1 ? "Save copy" : `Save all ${scanCount} copies`;
}

export function useOperationConfirmation() {
  const [pending, setPending] = useState<Pending | null>(null);
  const complete = useRef<((accepted: boolean) => void) | null>(null);

  useEffect(() => () => {
    complete.current?.(false);
    complete.current = null;
  }, []);

  function confirm(confirmation: Confirmation, scanCount?: number) {
    return new Promise<boolean>((resolve) => {
      complete.current?.(false);
      complete.current = resolve;
      setPending({ ...confirmation, scanCount });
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
  confirmation: Pending;
  onFinish: (accepted: boolean) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const scanning = confirmation.scanCount !== undefined;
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
        {deleting ? "Confirm deletion" : confirmation.warnings.length ? "Check for duplicate copies" : "Your library has changed"}
      </h2>
      {deleting ? (
        <p className="mt-2">Permanently delete {confirmation.deleteCount} selected copies?</p>
      ) : confirmation.warnings.length ? (
        <>
          <p className="mt-2">
            {scanning
              ? "Check the matches below. Saving adds every accepted copy to your library."
              : "These edits could leave you with multiple copies in the same format."}
          </p>
          <ul className="mt-3 divide-y divide-border">
            {confirmation.warnings.map((warning, index) => (
              <li key={index} className="space-y-1 py-2 break-words">
                <p className="font-semibold">{warning.title} · {FORMAT_LABELS[warning.format]}</p>
                <p>{scanning ? "In this scan" : "Selected for editing"} · {copyLabel(warning.additionalCopies)}</p>
                {warning.confirmed[warning.format] > 0 && (
                  <p>Already in your library · {copyLabel(warning.confirmed[warning.format])} in this format</p>
                )}
                {Object.values(warning.possible).some(Boolean) && (
                  <p className="text-sm text-muted-foreground">Possible matches · {counts(warning.possible)}</p>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-2">Your library changed since you reviewed these entries. Save anyway?</p>
      )}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button ref={cancelRef} variant="outline" onClick={() => onFinish(false)}>
          {scanning ? "Back to review" : "Cancel"}
        </Button>
        <Button
          className={deleting ? "bg-danger-button text-danger-foreground hover:bg-danger-hover" :
            "bg-primary text-primary-foreground hover:bg-primary-hover"}
          onClick={() => onFinish(true)}
        >
          {actionLabel(confirmation)}
        </Button>
      </div>
    </dialog>
  );
}
