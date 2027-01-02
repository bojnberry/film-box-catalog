"use client";

import { DISPOSITION_LABELS, DISPOSITIONS, isDisposition, type Disposition } from "@/lib/disposition";

export function DispositionSelect({ value, onChange, disabled, label }: {
  value: Disposition;
  onChange: (value: Disposition) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <select value={value} disabled={disabled} aria-label={label}
      className="h-10 rounded-lg border border-input bg-card px-2 text-sm text-foreground outline-none focus-visible:border-primary"
      onChange={(event) => {
        const value = event.target.value;
        if (isDisposition(value)) onChange(value);
      }}>
      {DISPOSITIONS.map((status) => <option key={status} value={status}>{DISPOSITION_LABELS[status]}</option>)}
    </select>
  );
}
