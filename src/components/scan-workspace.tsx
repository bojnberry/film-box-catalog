"use client";

import { ScanCrop } from "@/components/scan-crop";
import { SplitFilms } from "@/components/split-films";
import { MoviePicker } from "@/components/movie-picker";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Loader2, Trash2, Upload } from "lucide-react";
import { useOperationConfirmation } from "@/components/operation-confirmation";
import { FormatSelect } from "@/components/format-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { confirmedRequest } from "@/lib/confirmed-request";
import { FORMAT_LABELS, MEDIA_FORMATS, type MediaFormat } from "@/lib/format";
import { REVIEW_LABELS, scanReviewCsv, type ScanComparison } from "@/lib/scan-review";
import { normalizeTitle, physicalTitle } from "@/lib/normalize";
import type { FormatCounts } from "@/lib/ownership";
import type { ScannedTitle } from "@/lib/scan-types";

const DRAFT_KEY = "movie-box-scanner:review:v1";

type ReviewEntry = ScannedTitle & { id: number; accepted: boolean; imdbId?: string | null; matchLabel?: string; ambiguous?: boolean };

function formatCounts(counts: FormatCounts) {
  return MEDIA_FORMATS.filter((format) => counts[format] > 0)
    .map((format) => `${counts[format]} ${FORMAT_LABELS[format]}`).join(" · ");
}

function needsTitleReview(entry: ScannedTitle) {
  return entry.confidence === "medium" || entry.confidence === "low";
}

function reviewStops(rows: ReviewEntry[], comparisons?: ScanComparison[]) {
  const groups = {
    All: [] as number[],
    "Needs attention": [] as number[],
    "IMDb choices": [] as number[],
    Unreadable: [] as number[],
    "Possible duplicates": [] as number[],
    Unowned: [] as number[],
    "Already owned": [] as number[],
    "Other formats": [] as number[],
  };
  rows.forEach((row, i) => {
    const status = comparisons?.[i]?.status;
    groups.All.push(row.id);
    if (row.ambiguous) groups["IMDb choices"].push(row.id);
    if (!row.title.trim()) groups.Unreadable.push(row.id);
    if (!row.title.trim() || row.ambiguous || (needsTitleReview(row) && !row.accepted) || status === "unknown")
      groups["Needs attention"].push(row.id);
    if (status === "possible") groups["Possible duplicates"].push(row.id);
    if (status === "unowned") groups.Unowned.push(row.id);
    if (status === "same") groups["Already owned"].push(row.id);
    if (status === "other") groups["Other formats"].push(row.id);
  });
  return groups;
}

type ReviewGroup = keyof ReturnType<typeof reviewStops>;

// IDs increase in shelf order and survive edits, removals and partial saves.
function adjacentStop(ids: number[], anchor: number | null, forward: boolean) {
  if (forward) return ids.find(id => anchor === null || id > anchor);
  return [...ids].reverse().find(id => anchor === null || id < anchor);
}

type ScanState = "idle" | "scanning" | "review" | "saving" | "saved";

function ScanTimer() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const timer = window.setInterval(() => {
      setSeconds(Math.floor((performance.now() - start) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span className="tabular-nums">
      Reading titles… {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </span>
  );
}

export function ScanWorkspace() {
  const { confirm, dialog } = useOperationConfirmation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [provider, setProvider] = useState("openai");
  const [scanStats, setScanStats] = useState("");
  const [retryFile, setRetryFile] = useState<File | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [entries, setEntries] = useState<ReviewEntry[]>([]);
  const [state, setState] = useState<ScanState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [engine, setEngine] = useState<"openai" | "grok" | "ollama" | null>(
    null,
  );
  const [warning, setWarning] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const nextId = useRef(0);
  const busy = useRef(false);
  const [draftReady, setDraftReady] = useState(false);
  const [draftNotice, setDraftNotice] = useState("");
  const lastDraft = useRef<string | null>(null);

  useEffect(() => {
    if (draftReady) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const raw = window.localStorage.getItem(DRAFT_KEY);
        lastDraft.current = raw;
        if (raw !== null) {
          const draft = JSON.parse(raw);
          const rows: ReviewEntry[] = draft?.entries;
          if (!Array.isArray(rows) || !rows.length ||
              !rows.every(row => row && typeof row.title === "string" &&
                typeof row.accepted === "boolean" && MEDIA_FORMATS.includes(row.format) &&
                Number.isSafeInteger(row.id) && row.id >= 0 &&
                (row.imdbId == null || typeof row.imdbId === "string") &&
                (row.matchLabel === undefined || typeof row.matchLabel === "string")) ||
              new Set(rows.map(row => row.id)).size !== rows.length) {
            throw new Error("Invalid scan draft");
          }
          nextId.current = rows.reduce((id, row) => Math.max(id, row.id + 1), 0);
          setEntries(rows);
          setEngine(draft.engine === "openai" || draft.engine === "grok" || draft.engine === "ollama" ? draft.engine : null);
          setState("review");
          setDraftNotice(draft.saving
            ? "Restored a scan interrupted during save. Check your library before saving again."
            : "Restored your unfinished scan on this browser.");
        }
      } catch {
        if (lastDraft.current !== null) {
          try {
            window.localStorage.removeItem(DRAFT_KEY);
            lastDraft.current = null;
          } catch { /* Storage may be blocked. */ }
        }
        setDraftNotice("Could not restore a scan from this browser.");
      } finally {
        setDraftReady(true);
      }
    });
    return () => { cancelled = true; };
  }, [draftReady]);

  // Persist each committed edit before paint. Never store the photo or replay a save.
  useLayoutEffect(() => {
    if (!draftReady || state === "scanning") return;
    const raw = entries.length && (state === "review" || state === "saving")
      ? JSON.stringify({ entries, engine, saving: state === "saving" })
      : null;
    if (raw === lastDraft.current) return;
    let notice = "";
    try {
      if (window.localStorage.getItem(DRAFT_KEY) !== lastDraft.current) {
        notice = "Another tab changed this draft. Changes here won't be backed up.";
      } else {
        if (raw === null) window.localStorage.removeItem(DRAFT_KEY);
        else window.localStorage.setItem(DRAFT_KEY, raw);
        lastDraft.current = raw;
      }
    } catch {
      notice = "Could not update the backup on this browser. Keep this tab open.";
    }
    if (notice || !raw || state === "saving") queueMicrotask(() => setDraftNotice(notice));
  }, [draftReady, entries, engine, state]);

  const comparisonKey = JSON.stringify(entries.map(({ id, title, format, imdbId }) => ({ id, title, format, imdbId })));
  const [review, setReview] = useState<{ key: string; comparisons?: ScanComparison[]; error?: string }>();
  const comparisons = review?.key === comparisonKey ? review.comparisons : undefined;
  const comparisonError = review?.key === comparisonKey ? review.error : undefined;
  const [group, setGroup] = useState<ReviewGroup>("All");
  const [anchor, setAnchor] = useState<number | null>(null);
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const stops = reviewStops(entries, comparisons);
  const matches = stops[group];
  const previous = anchor === null ? undefined : adjacentStop(matches, anchor, false);
  const nextStop = adjacentStop(matches, anchor, true);
  const position = anchor === null ? -1 : matches.indexOf(anchor);

  function showRow(id: number | undefined) {
    setAnchor(id ?? null);
    if (id === undefined) return;
    setExpanded(old => ({ ...old, [id]: true }));
    requestAnimationFrame(() => {
      const element = document.getElementById("scan-row-" + id);
      element?.scrollIntoView({ block: "center" });
    });
  }

  function startReview() {
    setGroup("All");
    setAnchor(null);
    setExpanded({});
  }

  const editable = state === "review";
  const reviewCount = entries.filter((entry) => needsTitleReview(entry) && !entry.accepted).length;
  const acceptedCount = entries.filter((entry) => entry.accepted && entry.title.trim()).length;
  const canCompare = state === "review" || state === "saving" || state === "saved";

  useEffect(() => {
    // Fast Refresh can preserve a stale saving state after a failed error handler.
    if (state === "saving" && !busy.current) {
      queueMicrotask(() => {
        if (!busy.current) setState(current => current === "saving" ? "review" : current);
      });
      return;
    }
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
  }, [canCompare, comparisonKey, state]);

  function newEntry(entry: ScannedTitle): ReviewEntry {
    return { ...entry, id: nextId.current++, accepted: false };
  }

  function acceptEntries(predicate: (entry: ReviewEntry, index: number) => boolean) {
    setEntries((previous) => previous.map((entry, index) => ({
      ...entry, accepted: Boolean(entry.title.trim()) && !needsTitleReview(entry) && predicate(entry, index),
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
    setScanStats("");
    setPreviewUrl(null);
    setRetryFile(null);
    if (inputRef.current) inputRef.current.value = "";
    setError(null);
    setEntries([]);
    setState("idle");
    setEngine(null);
    setWarning(null);
    setSaveMessage(null);
  }

  function choosePhoto(file: File | undefined) {
    if (!draftReady || !file || busy.current || photo) return;
    if (state === "review" && entries.length) {
      setError("Save or discard the current scan before starting another.");
      return;
    }
    if (inputRef.current) inputRef.current.value = "";
    if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) {
      setError("Use a JPEG, PNG, WebP, or GIF photo.");
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setError("Image must be 12MB or smaller.");
      return;
    }
    setPhoto(file);
  }

  async function handleFile(file: File) {
    setPhoto(null);
    if (!file || busy.current) return;
    busy.current = true;
    setRetryFile(null);
    setError(null);
    setSaveMessage(null);
    setEngine(null);
    setWarning(null);

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(file));
    setState("scanning");

    const formData = new FormData();
    formData.append("image", file);
    formData.append("provider", provider);
    const started = performance.now();
    const elapsed = () => ((performance.now() - started) / 1000).toFixed(1) + "s";
    setScanStats("");

    try {
      const res = await fetch("/api/scan", { method: "POST", body: formData });
      const data = (await res.json().catch(() => null)) as {
        titles?: ScannedTitle[];
        model?: string;
        estimatedUsd?: number;
        engine?: "openai" | "grok" | "ollama";
        warning?: string;
        error?: string;
      } | null;

      if (!data || !res.ok) {
        throw new Error(data?.error || `Scanner returned an unexpected response (HTTP ${res.status}).`);
      }

      const cost = data.estimatedUsd == null ? "cost unavailable" : "est. US$" + data.estimatedUsd.toFixed(5);
      setScanStats([data.model ?? data.engine, elapsed(), cost].join(" · "));
      startReview();
      const next = data.titles ?? [];
      setEntries(
        (next.length ? next : [{ title: "", format: "unknown" as const }]).map(newEntry),
      );
      setEngine(data.engine ?? null);
      setWarning(data.warning ?? null);
      setState("review");
    } catch (err) {
      setScanStats(provider + " · " + elapsed() + " · cost unavailable");
      setRetryFile(file);
      setError(err instanceof TypeError
        ? "Lost contact with the scanner. Check your connection and try again."
        : err instanceof Error ? err.message : "Scan failed.");
      setState("idle");
    } finally {
      busy.current = false;
    }
  }

  function updateTitle(index: number, value: string) {
    setEntries((prev) =>
      prev.map((row, i) => (i === index ? { ...row, title: value, ambiguous: false, imdbId: undefined, matchLabel: undefined, accepted: false, confidence: undefined } : row)),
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
    setGroup("All");
    showRow(entry.id);
  }

  function setAllFormats(format: MediaFormat) {
    setEntries((prev) => prev.map((row) => ({ ...row, format, accepted: row.format === format && row.accepted })));
  }

  const unlinked = entries.filter(row => row.accepted && row.imdbId == null);
  const linked = entries.filter(row => row.accepted && row.imdbId);
  async function saveTitles(mode: "normal" | "unlinked" | "linked" = "normal") {
    const skipLookup = mode === "unlinked";
    if (busy.current || state !== "review") return;
    const selected = mode === "linked" ? linked : skipLookup ? unlinked : entries.filter((row) => row.accepted);
    if (!selected.length) return;
    if (selected.some((row) => !normalizeTitle(row.title))) {
      setError("Correct the selected titles before saving.");
      return;
    }

    if (mode === "linked" && !window.confirm("Save the selected IMDb IDs as entered? No OMDb verification or new year, genre or credit data will be fetched.")) return;
    if (skipLookup && !window.confirm(
      "Save " + selected.length + " accepted copies without IMDb links, years or credits? You can match them later in Library. Copies with a chosen IMDb ID will stay in review."
    )) return;
    const cleaned = selected.map(({ title, format, imdbId }) => ({ title: title.trim(), format, imdbId: skipLookup ? null : imdbId }));
    const selectedIds = new Set(selected.map(({ id }) => id));

    setError(null);
    busy.current = true;
    setState("saving");

    try {
      const data = await confirmedRequest<{ insertedCount: number; skippedCount: number }>(
        "/api/movies", "POST", { movies: cleaned, source: "scan", keepSelectedIds: mode === "linked" },
        (confirmation) => confirm(confirmation, cleaned.length),
        (titles, message) => {
          const unresolved = new Set(titles);
          const conflicts = selected.filter(row => row.imdbId === undefined && unresolved.has(row.title.trim()));
          setExpanded(old => ({ ...old, ...Object.fromEntries(conflicts.map(row => [row.id, true])) }));
          setGroup("IMDb choices");
          showRow(conflicts[0]?.id);
          setEntries(rows => rows.map(row =>
            selectedIds.has(row.id) && row.imdbId === undefined && unresolved.has(row.title.trim())
              ? { ...row, ambiguous: true } : row));
          setError(message);
        },
      );
      if (!data) {
        setState("review");
        return;
      }
      const { insertedCount, skippedCount } = data;
      const remaining = entries.filter((entry) => !selectedIds.has(entry.id));
      setEntries(remaining);
      const added = `Added ${insertedCount} ${insertedCount === 1 ? "copy" : "copies"}.`;
      const skipped = skippedCount ? ` ${skippedCount} invalid entries were skipped.` : "";
      const remainingMessage = remaining.length
        ? ` ${remaining.length} ${remaining.length === 1 ? "row remains" : "rows remain"} in review.`
        : "";
      setSaveMessage(added + skipped + remainingMessage);
      setState(remaining.length ? "review" : "saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed.");
      setState("review");
    } finally {
      busy.current = false;
      setState(current => current === "saving" ? "review" : current);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-5 pb-16 sm:px-8">
      {dialog}
      {photo && <ScanCrop file={photo} onScan={handleFile} onCancel={() => setPhoto(null)} />}
      <section className="animate-fade-up">
        <h1 className="font-[family-name:var(--font-display)] text-4xl tracking-[0.06em] text-foreground sm:text-5xl">
          Scan a shelf
        </h1>
        <p className="mt-3 max-w-xl text-base text-muted-foreground sm:text-lg">
          Drop a photo, then rotate or crop it so the titles read horizontally. Review titles and
          mark DVD / Blu-ray / VHS, then save.
        </p>
        <label className="mt-4 block text-sm">Scan provider
          <select className="mt-1 block w-full rounded-lg border border-border bg-card p-3"
            value={provider} disabled={state === "scanning" || !!photo}
            onChange={event => setProvider(event.target.value)}>
            <option value="openai">OpenAI Vision</option>
            <option value="auto">Grok with Ollama fallback</option>
            <option value="grok">Grok only</option>
            <option value="ollama">Ollama only</option>
          </select>
        </label>
        {scanStats && <p role="status" className="mt-2 text-sm">{scanStats}</p>}
      </section>

      <section
        className="animate-fade-up-delay group relative overflow-hidden rounded-2xl border border-border bg-card/80 shadow-[0_24px_80px_var(--tw-shadow-color)] shadow-scrim/35 backdrop-blur-sm"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          choosePhoto(e.dataTransfer.files?.[0]);
        }}
      >
        <div className="pointer-events-none absolute inset-0 scan-glow" />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={!draftReady || state === "scanning" || state === "saving"}
          className="relative flex min-h-[220px] w-full flex-col items-center justify-center gap-4 px-6 py-12 text-center transition-colors hover:bg-hover-surface disabled:opacity-70 sm:min-h-[280px]"
        >
          {previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={previewUrl}
              alt="Uploaded movie boxes"
              className="absolute inset-0 h-full w-full object-cover opacity-40 transition-opacity group-hover:opacity-50"
            />
          ) : null}
          <div className="relative z-10 flex flex-col items-center gap-3">
            {state === "scanning" ? (
              <Loader2 className="size-10 animate-spin text-primary" />
            ) : (
              <Upload className="size-10 text-primary" />
            )}
            <span className="font-[family-name:var(--font-display)] text-xl tracking-[0.12em] text-foreground uppercase">
              {state === "scanning" ? <ScanTimer /> : retryFile ? "Choose another photo" : "Upload shelf photo"}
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
          onChange={(e) => choosePhoto(e.target.files?.[0])}
        />
      </section>

      {draftNotice && <p role="status" className="text-sm text-foreground">{draftNotice}</p>}
      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-danger-border bg-danger-surface px-4 py-3 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      {retryFile && state === "idle" && !photo && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={() => void handleFile(retryFile)}>Retry with selected provider</Button>
          <Button type="button" variant="outline" onClick={resetReview}>Discard photo</Button>
          <p className="w-full text-sm text-muted-foreground">
            Retry sends the same image, including any crop, as a new request. API charges may apply.
          </p>
        </div>
      )}

      {warning ? (
        <p
          role="status"
          className="rounded-lg border border-warning bg-warning-surface px-4 py-3 text-sm text-warning"
        >
          Used Ollama because Grok Vision failed: {warning}
        </p>
      ) : null}

      {(state === "review" || state === "saving" || state === "saved") && (
        <section className="animate-fade-up space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-[family-name:var(--font-display)] text-2xl tracking-[0.08em] text-foreground">
                Review scan
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Check ownership and save the copies you accept. Any remaining rows stay in review.
              </p>
            </div>
            <span className="rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs text-primary">
              {engine === "openai" ? "OpenAI — edit anything that looks off" : engine === "grok"
                ? "Grok Vision — edit anything that looks off"
                : "Ollama — edit anything that looks off"}
            </span>
          </div>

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
            {acceptedCount} of {entries.length} accepted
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

          {reviewCount > 0 && (
            <p role="status" className="rounded-lg border border-warning bg-warning-surface px-3 py-2 text-sm text-warning">
              {reviewCount} {reviewCount === 1 ? "item needs" : "items need"} a title check. Tap a row to edit it. Choose a category to jump between matching rows.
            </p>
          )}

          {!!entries.length && (
            <nav aria-label="Navigate scan in shelf order"
              className="sticky top-0 z-20 space-y-1 rounded-lg border border-border bg-card p-2 shadow-lg">
              <div className="flex items-center gap-2">
                <select aria-label="Jump to category" value={group}
                  className="h-10 min-w-0 flex-1 rounded-md border border-border bg-card px-1 text-base"
                  onChange={e => {
                    const target = e.target.value as ReviewGroup;
                    setGroup(target);
                    showRow(stops[target][0]);
                  }}>
                  {(Object.keys(stops) as ReviewGroup[]).map(name => (
                    <option key={name} value={name} disabled={!stops[name].length}>
                      {name} ({stops[name].length})
                    </option>
                  ))}
                </select>
                <Button type="button" variant="outline" className="px-2" disabled={previous === undefined}
                  onClick={() => showRow(previous)}>Previous</Button>
                <Button type="button" variant="outline" className="px-2" disabled={nextStop === undefined}
                  onClick={() => showRow(nextStop)}>Next</Button>
              </div>
              <p role="status" className="text-xs text-muted-foreground">
                {position >= 0 ? (position + 1) + " of " + matches.length + " · Row " + (stops.All.indexOf(matches[position]) + 1)
                  : matches.length + " in category"} · Shelf order
              </p>
            </nav>
          )}

          <ul className="space-y-2">
            {entries.map((entry, index) => {
              const comparison = comparisons?.[index];
              const open = expanded[entry.id] ?? !!entry.ambiguous;
              const owned = comparison && formatCounts(comparison.confirmed);
              const possible = comparison && formatCounts(comparison.possible);
              return (
                <li
                  key={entry.id} id={"scan-row-" + entry.id}
                  className={`scroll-mt-24 space-y-2 rounded-lg border px-2 py-1 ${anchor === entry.id ? "ring-2 ring-primary" : ""} ${
                    needsTitleReview(entry) && !entry.accepted ? "border-warning bg-warning-surface"
                      : entry.accepted ? "border-border bg-selected-surface" : "border-border bg-card/70"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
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
                  <button type="button" aria-expanded={open}
                    className="flex min-h-10 min-w-0 flex-1 items-center gap-2 text-left text-sm"
                    onClick={() => {
                      setAnchor(entry.id);
                      setExpanded(old => ({ ...old, [entry.id]: !open }));
                    }}>
                    <span className="text-xs text-muted-foreground">{index + 1}</span>
                    <span className="min-w-0 flex-1 truncate">{entry.title.trim() || "Unreadable"}</span>
                    {entry.ambiguous && <span className="text-warning">IMDb?</span>}
                    {comparison?.status === "possible" && <span className="text-warning">Possible</span>}
                    {comparison?.status === "same" && <span>Owned</span>}
                    {comparison?.status === "other" && <span>Other format</span>}
                    <span className="text-xs text-muted-foreground">{FORMAT_LABELS[entry.format]}</span>
                    <span aria-hidden="true">{open ? "▴" : "▾"}</span>
                  </button>
                  </div>
                  {open && <div className="space-y-2 pb-2">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <Input
                        aria-label={`Movie title (row ${index + 1})`}
                        value={entry.title}
                        onChange={(e) => {
                          setExpanded(old => ({ ...old, [entry.id]: true }));
                          setAnchor(entry.id);
                          updateTitle(index, e.target.value);
                        }}
                        placeholder="Movie title"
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
                  {entry.ambiguous && <p className="font-semibold text-warning">Multiple films share this title. Choose a match for this copy.</p>}
                  <MoviePicker title={physicalTitle(entry.title).base} disabled={!editable} label={entry.matchLabel}
                    onPick={(imdbId, matchLabel) => {
                      setEntries(rows => rows.map(row => row.id === entry.id ? { ...row, ambiguous: false, imdbId, matchLabel } : row));
                      setError(null);
                    }} />
                  <SplitFilms title={entry.title} format={entry.format} disabled={!editable}
                    onSaved={ids => {
                      setEntries(rows => rows.filter(row => row.id !== entry.id));
                      setSaveMessage(`Saved ${ids.length} films.`);
                      if (entries.length === 1) setState("saved");
                    }} />
                  {needsTitleReview(entry) && !entry.accepted && (
                    <p className="text-sm font-semibold text-warning">
                      {entry.title ? `${entry.confidence === "low" ? "Low" : "Medium"} confidence` : "Title unreadable — enter title"}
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
                  </div>}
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
                acceptedCount ? `Save ${acceptedCount} accepted ${acceptedCount === 1 ? "copy" : "copies"}` : "Save accepted copies"
              )}
            </Button>
            {linked.length > 0 && (
              <Button type="button" variant="outline" disabled={!editable} onClick={() => void saveTitles("linked")}>
                Save {linked.length} with IMDb IDs only
              </Button>
            )}
            {unlinked.length > 0 && (
              <Button type="button" variant="outline" disabled={!editable} onClick={() => void saveTitles("unlinked")}>
                Save {unlinked.length} without IMDb lookup
              </Button>
            )}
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
            <p role="status" className="rounded-lg border border-success bg-success-surface px-4 py-3 text-sm text-success">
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
