"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  BULK_ACTIONS,
  isBulkActionName,
  isLabelAction,
  type BulkAction,
  type BulkActionName,
} from "@/lib/bulk-actions";
import { FormatSelect } from "./format-select";
import type { MediaFormat } from "@/lib/format";

export function BulkToolbar({ disabled, onApply }: {
  disabled: boolean;
  onApply: (action: BulkAction) => void;
}) {
  const [type, setType] = useState<BulkActionName>("mark-watched");
  const [format, setFormat] = useState<MediaFormat>("dvd");
  const [labels, setLabels] = useState("");
  const labelAction = isLabelAction(type);
  const names = labels.split(",").map((name) => name.trim()).filter(Boolean);

  return (
    <form
      aria-label="Bulk actions"
      className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--film-line)] bg-[var(--film-panel)] p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled || (labelAction && !names.length)) return;
        if (type === "change-format") onApply({ type, format });
        else if (labelAction) onApply({ type, names });
        else onApply({ type });
      }}
    >
      <select
        aria-label="Bulk action"
        className="h-10 rounded-lg border border-[var(--film-line)] bg-[var(--film-panel)] px-2 text-sm text-[var(--film-cream)]"
        value={type}
        disabled={disabled}
        onChange={(event) => {
          const value = event.target.value;
          if (isBulkActionName(value)) {
            setType(value);
            setLabels("");
          }
        }}
      >
        {Object.entries(BULK_ACTIONS).map(([value, label]) => (
          <option key={value} value={value}>{label}</option>
        ))}
      </select>
      {labelAction && (
        <Input
          className="w-full sm:w-56"
          aria-label={type.endsWith("tags") ? "Tags (comma-separated)" : "Genres (comma-separated)"}
          placeholder="Separate names with commas"
          value={labels}
          onChange={(event) => setLabels(event.target.value)}
          disabled={disabled}
        />
      )}
      {type === "change-format" && (
        <FormatSelect value={format} onChange={setFormat} disabled={disabled} aria-label="New media format" />
      )}
      <Button
        type="submit"
        disabled={disabled || (labelAction && !names.length)}
        className={type === "delete" ? "bg-red-800 text-white hover:bg-red-700" :
          "bg-[var(--film-amber)] text-[#1a1208] hover:bg-[var(--film-amber)]/90"}
      >
        {type === "delete" ? "Review deletion" : "Apply to selected"}
      </Button>
    </form>
  );
}
