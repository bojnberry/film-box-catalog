"use client";

import { FORMAT_LABELS, MEDIA_FORMATS, type MediaFormat } from "@/lib/format";
import { cn } from "@/lib/utils";

type FormatSelectProps = {
  value: MediaFormat;
  onChange: (value: MediaFormat) => void;
  disabled?: boolean;
  className?: string;
  id?: string;
  "aria-label"?: string;
};

export function FormatSelect({
  value,
  onChange,
  disabled,
  className,
  id,
  "aria-label": ariaLabel = "Media format",
}: FormatSelectProps) {
  return (
    <select
      id={id}
      aria-label={ariaLabel}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as MediaFormat)}
      className={cn(
        "h-10 shrink-0 rounded-lg border border-[var(--film-line)] bg-[var(--film-panel)] px-2 text-sm text-[var(--film-cream)] outline-none focus-visible:border-[var(--film-amber)] disabled:opacity-50",
        className,
      )}
    >
      {MEDIA_FORMATS.map((format) => (
        <option key={format} value={format}>
          {FORMAT_LABELS[format]}
        </option>
      ))}
    </select>
  );
}
