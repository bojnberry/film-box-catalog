"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Loader2, Trash2, Upload } from "lucide-react";
import { useOperationConfirmation } from "@/components/operation-confirmation";
import { FormatSelect } from "@/components/format-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { confirmedRequest } from "@/lib/confirmed-request";
import { FORMAT_LABELS, MEDIA_FORMATS, type MediaFormat } from "@/lib/format";
import { REVIEW_LABELS, scanReviewCsv, type ScanComparison } from "@/lib/scan-review";
import type { FormatCounts } from "@/lib/ownership";
import type { ScanEngine } from "@/lib/extract";
import type { ScannedTitle } from "@/lib/scan-types";

type ReviewEntry = ScannedTitle & { id: number; accepted: boolean };

function formatCounts(counts: FormatCounts) {
  return MEDIA_FORMATS.filter((format) => counts[format] > 0)
    .map((format) => `${counts[format]} ${FORMAT_LABELS[format]}`).join(" · ");
}

type ScanMode = "whole" | "sections" | "rotated-sections";

type ScanState = "idle" | "scanning" | "review" | "saving" | "saved";

export function ScanWorkspace() {
  const { confirm, dialog } = useOperationConfirmation();
  const scanFile = useRef<File | null>(null);
  const [scanMode, setScanMode] = useState<ScanMode>("whole");
  const [activeScanMode, setActiveScanMode] = useState<ScanMode>("whole");
  const inputRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [entries, setEntries] = useState<ReviewEntry[]>([]);
  const [state, setState] = useState<ScanState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [engine, setEngine] = useState<ScanEngine | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const nextId = useRef(0);
  const busy = useRef(false);
  const comparisonKey = JSON.stringify(entries.map(({ id, title, format }) => ({ id, title, format })));
  const [review, setReview] = useState<{ key: string; comparisons?: ScanComparison[]; error?: string }>();
  const comparisons = review?.key === comparisonKey ? review.comparisons : undefined;
  const comparisonError = review?.key === comparisonKey ? review.error : undefined;
  const editable = state === "review";
  const questionableCount = entries.filter((entry) => entry.needsReview && entry.title.trim() && !entry.accepted).length;
  const untitledCount = entries.filter((entry) => !entry.title.trim()).length;
  const acceptedCount = entries.filter((entry) => entry.accepted && entry.title.trim()).length;
  const canCompare = state === "review" || state === "saving" || state === "saved";

  useEffect(() => {
    if (!canCompare || comparisonKey === "[]") return;
    const controller = new AbortController();
    const timeout = setTimeout(async () => {
      try {
        const response = await fetch("/api/scan/review", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: comparisonKey,
          signal: controller.signal,
        });
        const data = await response.json() as { comparisons?: ScanComparison[]; error?: string };
        if (!response.ok) throw new Error(data.error || "Could not compare ownership.");
        if (!controller.signal.aborted) setReview({ key: comparisonKey, comparisons: data.comparisons });
      } catch (cause) {
        if (!controller.signal.aborted) setReview({
          key: comparisonKey,
          error: cause instanceof Error ? cause.message : "Could not compare ownership.",
        });
      }
    }, 250);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [canCompare, comparisonKey]);

  function newEntry(entry: ScannedTitle): ReviewEntry {
    return { ...entry, id: nextId.current++, accepted: false };
  }

  function acceptEntries(predicate: (entry: ReviewEntry, index: number) => boolean) {
    setEntries((previous) => previous.map((entry, index) => ({
      ...entry, accepted: Boolean(entry.title.trim()) && !entry.needsReview && predicate(entry, index),
    })));
  }

  function exportReview() {
    if (!comparisons) return;
    const csv = scanReviewCsv(entries.map((entry, index) => ({
      ...entry, comparison: comparisons[index],
    })).filter(({ title }) => title.trim()));
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "movie-box-scan-review.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function resetReview() {
    if (busy.current) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    scanFile.current = null;
    setActiveScanMode("whole");
    if (inputRef.current) inputRef.current.value = "";
    setError(null);
    setEntries([]);
    setState("idle");
    setEngine(null);
    setWarning(null);
    setSaveMessage(null);
  }

  async function handleFile(file?: File, mode = scanMode, retry = false) {
    if (!file || busy.current) return;
    busy.current = true;
    setError(null);
    setSaveMessage(null);
    setWarning(null);
    if (!retry) {
      setEngine(null);
      setEntries([]);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(URL.createObjectURL(file));
      scanFile.current = file;
    }
    setActiveScanMode(mode);
    setState("scanning");

    const formData = new FormData();
    formData.append("image", file);
    if (mode !== "whole") formData.append("strategy", mode);

    try {
      const res = await fetch("/api/scan", { method: "POST", body: formData });
      const data = (await res.json()) as {
        titles?: ScannedTitle[];
        engine?: ScanEngine;
        warning?: string;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || "Scan failed.");
      }

      const next = data.titles ?? [];
      setEntries(
        (next.length ? next : [{ title: "", format: "unknown" as const }]).map(newEntry),
      );
      setEngine(data.engine ?? null);
      setWarning(data.warning ?? null);
      setState("review");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scan failed.");
      setState(retry && entries.length ? "review" : "idle");
    } finally {
      busy.current = false;
    }
  }

  function updateTitle(index: number, value: string) {
    setEntries((prev) =>
      prev.map((row, i) => (i === index ? { ...row, title: value, accepted: false, needsReview: false } : row)),
    );
  }

  function updateFormat(index: number, format: MediaFormat) {
    setEntries((prev) =>
      prev.map((row, i) => (i === index ? { ...row, format, accepted: row.format === format && row.accepted } : row)),
    );
  }

  function removeEntry(index: number) {
    setEntries((prev) => prev.filter((_, i) => i !== index));
  }

  function addBlankEntry() {
    const entry = newEntry({ title: "", format: "unknown" });
    setEntries((prev) => [...prev, entry]);
  }

  function setAllFormats(format: MediaFormat) {
    setEntries((prev) => prev.map((row) => ({ ...row, format, accepted: row.format === format && row.accepted })));
  }

  async function saveTitles() {
    if (busy.current || state !== "review") return;
    const cleaned = entries
      .filter((row) => row.accepted)
      .map((row) => ({ title: row.title.trim(), format: row.format }))
      .filter((row) => row.title);
    if (!cleaned.length) {
      setError("Add at least one title before saving.");
      return;
    }

    setError(null);
    busy.current = true;
    setState("saving");

    try {
      const data = await confirmedRequest<{ insertedCount: number; skippedCount: number }>(
        "/api/movies", "POST", { movies: cleaned, source: "scan" }, confirm,
      );
      if (!data) {
        setState("review");
        return;
      }
      const { insertedCount, skippedCount } = data;
      setSaveMessage(
        `Added ${insertedCount} ${insertedCount === 1 ? "copy" : "copies"}` +
        (skippedCount ? `, skipped ${skippedCount} invalid entries.` : "."),
      );
      setState("saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed.");
      setState("review");
    } finally {
      busy.current = false;
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-5 pb-16 sm:px-8">
      {dialog}
      <section className="animate-fade-up">
        <h1 className="font-[family-name:var(--font-display)] text-4xl tracking-[0.06em] text-foreground sm:text-5xl">
          Scan a shelf
        </h1>
        <p className="mt-3 max-w-xl text-base text-muted-foreground sm:text-lg">
          Drop a photo of movie boxes or spines. Prefers Grok Vision (xAI API),
          then local Ollama if running. Review the scan and
          mark DVD / Blu-ray / VHS, then save.
        </p>
      </section>

      <label className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        Scan mode
        <select
          className="rounded-md border border-input bg-card px-2 py-2 text-foreground"
          value={scanMode}
          disabled={state === "scanning" || state === "saving"}
          onChange={(event) => setScanMode(event.target.value as ScanMode)}
        >
          <option value="whole">Whole photo</option>
          <option value="sections">Grok sections for dense stacks</option>
          <option value="rotated-sections">Grok sections, rotated 180°</option>
        </select>
      </label>

      <section
        className="animate-fade-up-delay group relative overflow-hidden rounded-2xl border border-border bg-card/80 shadow-[0_24px_80px_var(--tw-shadow-color)] shadow-scrim/35 backdrop-blur-sm"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void handleFile(e.dataTransfer.files?.[0]);
        }}
      >
        <div className="pointer-events-none absolute inset-0 scan-glow" />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={state === "scanning" || state === "saving"}
          className="relative flex min-h-[220px] w-full flex-col items-center justify-center gap-4 px-6 py-12 text-center transition-colors hover:bg-hover-surface disabled:opacity-70 sm:min-h-[280px]"
        >
          {previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={previewUrl}
              alt="Uploaded movie boxes"
              className={`absolute inset-0 h-full w-full object-cover opacity-40 transition-opacity group-hover:opacity-50 ${activeScanMode === "rotated-sections" ? "rotate-180" : ""}`}
            />
          ) : null}
          <div className="relative z-10 flex flex-col items-center gap-3">
            {state === "scanning" ? (
              <Loader2 className="size-10 animate-spin text-primary" />
            ) : (
              <Upload className="size-10 text-primary" />
            )}
            <span className="font-[family-name:var(--font-display)] text-xl tracking-[0.12em] text-foreground uppercase">
              {state === "scanning" ? (activeScanMode === "whole" ? "Reading titles…" : "Scanning sections…") : "Upload shelf photo"}
            </span>
            <span className="max-w-sm text-sm text-muted-foreground">
              JPEG, PNG, WebP, or GIF — up to 12MB.
            </span>
          </div>
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="hidden"
          onChange={(e) => void handleFile(e.target.files?.[0])}
        />
      </section>

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-danger-border bg-danger-surface px-4 py-3 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      {warning ? (
        <p
          role="status"
          className="rounded-lg border border-warning bg-warning-surface px-4 py-3 text-sm text-warning"
        >
          {warning}{engine === "ollama" ? " Using Ollama." : ""}
        </p>
      ) : null}

      {previewUrl && !acceptedCount && (state === "review" || state === "idle") && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline"
            onClick={() => void handleFile(scanFile.current ?? undefined, "sections", true)}>
            Retry with Grok in sections
          </Button>
          <Button type="button" variant="outline"
            onClick={() => void handleFile(scanFile.current ?? undefined, "rotated-sections", true)}>
            Rotate 180° and retry in sections
          </Button>
        </div>
      )}

      {(state === "review" || state === "saving" || state === "saved") && (
        <section className="animate-fade-up space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-[family-name:var(--font-display)] text-2xl tracking-[0.08em] text-foreground">
                Review scan
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Check ownership, correct titles or formats, and accept the copies you want to save.
              </p>
            </div>
            {engine && (
              <span className="rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs text-primary">
                {engine === "grok" ? "Grok Vision" : "Ollama"} — edit anything that looks off
              </span>
            )}
          </div>

          {engine === "ollama" && (
            <p className="text-sm text-warning">
              Ollama’s reads are unverified. Check each title against the photo before accepting it.
            </p>
          )}
          {questionableCount > 0 && (
            <p role="status" className="rounded-lg border border-warning bg-warning-surface px-3 py-2 text-sm text-warning">
              Scan needs review. {questionableCount} {questionableCount === 1 ? "highlighted title needs checking" : "highlighted titles need checking"}. Correct each guess or accept it individually.
            </p>
          )}
          {untitledCount > 0 && (
            <p role="status" className="text-sm text-warning">
              {untitledCount} {untitledCount === 1 ? "row needs a title" : "rows need titles"} before you can accept them.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>Set all to</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={state === "saving" || state === "saved"}
              onClick={() => setAllFormats("dvd")}
              className="border-border bg-transparent text-foreground hover:bg-hover-surface"
            >
              DVD
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={state === "saving" || state === "saved"}
              onClick={() => setAllFormats("bluray")}
              className="border-border bg-transparent text-foreground hover:bg-hover-surface"
            >
              Blu-ray
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={state === "saving" || state === "saved"}
              onClick={() => setAllFormats("vhs")}
              className="border-border bg-transparent text-foreground hover:bg-hover-surface"
            >
              VHS
            </Button>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={!editable || !entries.length} onClick={() => acceptEntries(() => true)}>
              Accept all clear reads
            </Button>
            <Button type="button" variant="outline" disabled={!editable || !acceptedCount} onClick={() => acceptEntries(() => false)}>
              Deny all
            </Button>
            <Button type="button" variant="outline" disabled={!editable || !comparisons}
              onClick={() => acceptEntries((_, index) => comparisons?.[index]?.canAcceptUnowned === true)}>
              Accept only unowned
            </Button>
            <Button type="button" variant="outline" disabled={!editable || !comparisons}
              onClick={() => acceptEntries((_, index) => comparisons?.[index]?.canAcceptMissingFormat === true)}>
              Accept only missing formats
            </Button>
          </div>
          <p role="status" className="text-sm text-muted-foreground">
            {acceptedCount} accepted of {entries.filter((entry) => entry.title.trim()).length}
            {comparisonError ? ` · ${comparisonError}` : !comparisons && entries.length ? " · Comparing ownership…" : ""}
          </p>
          {comparisons && (
            <ul aria-label="Ownership summary" className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
              {Object.entries(REVIEW_LABELS).map(([status, label]) => {
                const count = comparisons.filter((entry) => entry.status === status).length;
                return count > 0 && status !== "incomplete" ? <li key={status}>{label} · {count}</li> : null;
              })}
            </ul>
          )}

          <ul className="space-y-2">
            {entries.map((entry, index) => {
              const comparison = comparisons?.[index];
              const owned = comparison && formatCounts(comparison.confirmed);
              const possible = comparison && formatCounts(comparison.possible);
              return (
                <li
                  key={entry.id}
                  className={`space-y-2 rounded-lg border p-3 ${
                    entry.needsReview && !entry.accepted ? "border-warning bg-warning-surface"
                      : entry.accepted ? "border-border bg-selected-surface" : "border-border bg-card/70"
                  }`}
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <input
                        type="checkbox"
                        className="size-4 shrink-0 accent-primary"
                        aria-label={`Accept ${entry.title || "candidate"} (row ${index + 1})`}
                        checked={entry.accepted}
                        disabled={!editable || !entry.title.trim()}
                        onChange={(event) => {
                          const accepted = event.target.checked;
                          setEntries((previous) => previous.map((row) =>
                            row.id === entry.id ? { ...row, accepted } : row,
                          ));
                        }}
                      />
                      <Input
                        aria-label={`Movie title (row ${index + 1})`}
                        value={entry.title}
                        onChange={(e) => updateTitle(index, e.target.value)}
                        placeholder="Enter movie title"
                        className="h-10 border-input bg-card text-foreground placeholder:text-muted-foreground"
                        disabled={state === "saving" || state === "saved"}
                      />
                    </div>
                    <div className="flex items-center gap-2 sm:w-auto">
                      <FormatSelect
                        value={entry.format}
                        onChange={(format) => updateFormat(index, format)}
                        disabled={state === "saving" || state === "saved"}
                        className="w-full sm:w-32"
                        aria-label={`Format for ${entry.title || "title"}`}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="Remove title"
                        onClick={() => removeEntry(index)}
                        disabled={state === "saving" || state === "saved"}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>
                  {entry.needsReview && !entry.accepted && (
                    <p className="text-sm font-semibold text-warning">
                      {entry.title ? (engine === "ollama" ? "Unverified read" : "Best guess") : "Title or position could not be confirmed"}
                    </p>
                  )}
                  {comparison && comparison.status !== "incomplete" && (
                    <p className="text-sm text-muted-foreground">
                      <strong className={comparison.status === "possible" || comparison.status === "unknown" ? "text-warning" : "text-foreground"}>
                        {REVIEW_LABELS[comparison.status]}
                      </strong>
                      {owned && ` · Owned: ${owned}`}
                      {possible && ` · Possible: ${possible}`}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={addBlankEntry}
              disabled={state === "saving" || state === "saved"}
              className="border-border bg-transparent text-foreground hover:bg-hover-surface"
            >
              Add blank row
            </Button>
            <Button
              type="button"
              onClick={() => void saveTitles()}
              disabled={!editable || !acceptedCount}
              className="bg-primary text-primary-foreground hover:bg-primary-hover"
            >
              {state === "saving" ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Saving…
                </>
              ) : (
                "Save accepted copies"
              )}
            </Button>
            <Button type="button" variant="outline" onClick={exportReview} disabled={!editable || !comparisons || !entries.some((entry) => entry.title.trim())}>
              Export comparison CSV
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={state === "saving"}
              onClick={resetReview}
              className="text-muted-foreground hover:text-foreground"
            >
              {state === "saved" ? "Start over" : "Discard scan"}
            </Button>
          </div>

          {saveMessage ? (
            <p className="rounded-lg border border-success bg-success-surface px-4 py-3 text-sm text-success">
              {saveMessage}{" "}
              <Link href="/library" className="underline underline-offset-2">
                Open library
              </Link>
            </p>
          ) : null}
        </section>
      )}
    </div>
  );
}
