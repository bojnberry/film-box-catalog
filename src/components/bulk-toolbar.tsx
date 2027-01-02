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
import { DispositionSelect } from "./disposition-select";
import type { Disposition } from "@/lib/disposition";
import { FormatSelect } from "./format-select";
import type { MediaFormat } from "@/lib/format";

export function BulkToolbar({ disabled, onApply }: {
  disabled: boolean;
  onApply: (action: BulkAction) => void;
}) {
  const [type, setType] = useState<BulkActionName>("mark-watched");
  const [format, setFormat] = useState<MediaFormat>("dvd");
  const [disposition, setDisposition] = useState<Disposition>("sell");
  const [labels, setLabels] = useState("");
  const labelAction = isLabelAction(type);
  const names = labels.split(",").map((name) => name.trim()).filter(Boolean);

  return (
    <form
      aria-label="Bulk actions"
      className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled || (labelAction && !names.length)) return;
        if (type === "change-format") onApply({ type, format });
        else if (type === "change-disposition") onApply({ type, disposition });
        else if (labelAction) onApply({ type, names });
        else onApply({ type });
      }}
    >
      <select
        aria-label="Bulk action"
        className="h-10 rounded-lg border border-input bg-card px-2 text-sm text-foreground"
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
      {type === "change-disposition" && (
        <DispositionSelect value={disposition} onChange={setDisposition} disabled={disabled} label="New selling status" />
      )}
      {type === "change-format" && (
        <FormatSelect value={format} onChange={setFormat} disabled={disabled} aria-label="New media format" />
      )}
      <Button
        type="submit"
        disabled={disabled || (labelAction && !names.length)}
        className={type === "delete" ? "bg-danger-button text-danger-foreground hover:bg-danger-hover" :
          "bg-primary text-primary-foreground hover:bg-primary-hover"}
      >
        {type === "delete" ? "Review deletion" : "Apply to selected"}
      </Button>
    </form>
  );
}
