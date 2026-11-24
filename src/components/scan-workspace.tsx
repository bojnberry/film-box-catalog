"use client";

import { useRef, useState, useTransition } from "react";
import { Film, Loader2, Trash2, Upload } from "lucide-react";
import { FormatSelect } from "@/components/format-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { MediaFormat } from "@/lib/format";
import type { ScannedTitle } from "@/lib/scan-types";

type ScanState = "idle" | "scanning" | "review" | "saving" | "saved";

export function ScanWorkspace() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [entries, setEntries] = useState<ScannedTitle[]>([]);
  const [state, setState] = useState<ScanState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [engine, setEngine] = useState<"grok" | "ollama" | "tesseract" | null>(
    null,
  );
  const [warning, setWarning] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function resetReview() {
    setEntries([]);
    setState("idle");
    setEngine(null);
    setWarning(null);
    setSaveMessage(null);
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setSaveMessage(null);
    setEngine(null);
    setWarning(null);

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(file));
    setState("scanning");

    const formData = new FormData();
    formData.append("image", file);

    try {
      const res = await fetch("/api/scan", { method: "POST", body: formData });
      const data = (await res.json()) as {
        titles?: ScannedTitle[];
        engine?: "grok" | "ollama" | "tesseract";
        warning?: string;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || "Scan failed.");
      }

      const next = data.titles ?? [];
      setEntries(
        next.length ? next : [{ title: "", format: "unknown" as MediaFormat }],
      );
      setEngine(data.engine ?? "tesseract");
      setWarning(data.warning ?? null);
      setState("review");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scan failed.");
      setState("idle");
    }
  }

  function updateTitle(index: number, value: string) {
    setEntries((prev) =>
      prev.map((row, i) => (i === index ? { ...row, title: value } : row)),
    );
  }

  function updateFormat(index: number, format: MediaFormat) {
    setEntries((prev) =>
      prev.map((row, i) => (i === index ? { ...row, format } : row)),
    );
  }

  function removeEntry(index: number) {
    setEntries((prev) => prev.filter((_, i) => i !== index));
  }

  function addBlankEntry() {
    setEntries((prev) => [...prev, { title: "", format: "unknown" }]);
  }

  function setAllFormats(format: MediaFormat) {
    setEntries((prev) => prev.map((row) => ({ ...row, format })));
  }

  async function saveTitles() {
    const cleaned = entries
      .map((row) => ({ title: row.title.trim(), format: row.format }))
      .filter((row) => row.title);
    if (!cleaned.length) {
      setError("Add at least one title before saving.");
      return;
    }

    setError(null);
    setState("saving");

    try {
      const res = await fetch("/api/movies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ movies: cleaned, source: "scan" }),
      });
      const data = (await res.json()) as {
        insertedCount?: number;
        skippedCount?: number;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || "Save failed.");
      }

      const inserted = data.insertedCount ?? 0;
      const skipped = data.skippedCount ?? 0;
      setSaveMessage(
        inserted === 0
          ? `No new titles added${skipped ? ` (${skipped} already in library)` : ""}.`
          : `Added ${inserted} title${inserted === 1 ? "" : "s"}${
              skipped ? `, skipped ${skipped} duplicate${skipped === 1 ? "" : "s"}` : ""
            }.`,
      );
      setState("saved");
      startTransition(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed.");
      setState("review");
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-5 pb-16 sm:px-8">
      <section className="animate-fade-up">
        <h1 className="font-[family-name:var(--font-display)] text-4xl tracking-[0.06em] text-[var(--film-cream)] sm:text-5xl">
          Scan a shelf
        </h1>
        <p className="mt-3 max-w-xl text-base text-[var(--film-muted)] sm:text-lg">
          Drop a photo of movie boxes or spines. Prefers Grok Vision (xAI API),
          then local Ollama if running, otherwise Tesseract. Confirm titles and
          mark DVD / Blu-ray / VHS, then save.
        </p>
      </section>

      <section
        className="animate-fade-up-delay group relative overflow-hidden rounded-2xl border border-[var(--film-line)] bg-[var(--film-panel)]/80 shadow-[0_24px_80px_rgba(0,0,0,0.35)] backdrop-blur-sm"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void handleFile(e.dataTransfer.files?.[0]);
        }}
      >
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(212,160,74,0.12),transparent_55%)]" />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={state === "scanning" || state === "saving"}
          className="relative flex min-h-[220px] w-full flex-col items-center justify-center gap-4 px-6 py-12 text-center transition-colors hover:bg-white/[0.02] disabled:opacity-70 sm:min-h-[280px]"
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
              <Loader2 className="size-10 animate-spin text-[var(--film-amber)]" />
            ) : (
              <Upload className="size-10 text-[var(--film-amber)]" />
            )}
            <span className="font-[family-name:var(--font-display)] text-xl tracking-[0.12em] text-[var(--film-cream)] uppercase">
              {state === "scanning" ? "Reading titles…" : "Upload shelf photo"}
            </span>
            <span className="max-w-sm text-sm text-[var(--film-muted)]">
              JPEG, PNG, WebP, or GIF — up to 12MB. Offline OCR may take longer
              on the first run.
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
          className="rounded-lg border border-red-500/30 bg-red-950/40 px-4 py-3 text-sm text-red-200"
        >
          {error}
        </p>
      ) : null}

      {warning ? (
        <p
          role="status"
          className="rounded-lg border border-[var(--film-amber)]/40 bg-[var(--film-amber)]/10 px-4 py-3 text-sm text-[var(--film-cream)]"
        >
          Grok Vision failed, fell back to {engine ?? "OCR"}: {warning}
        </p>
      ) : null}

      {(state === "review" || state === "saving" || state === "saved") && (
        <section className="animate-fade-up space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-[family-name:var(--font-display)] text-2xl tracking-[0.08em] text-[var(--film-cream)]">
                Confirm titles
              </h2>
              <p className="mt-1 text-sm text-[var(--film-muted)]">
                Edit titles, set DVD / Blu-ray / VHS, then add to your library.
              </p>
            </div>
            <span className="rounded-md border border-[var(--film-amber)]/40 bg-[var(--film-amber)]/10 px-2.5 py-1 text-xs text-[var(--film-amber)]">
              {engine === "grok"
                ? "Grok Vision — edit anything that looks off"
                : engine === "ollama"
                  ? "Ollama — edit anything that looks off"
                  : "Tesseract — set XAI_API_KEY or run Ollama for better reads"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--film-muted)]">
            <span>Set all to</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={state === "saving" || state === "saved"}
              onClick={() => setAllFormats("dvd")}
              className="border-[var(--film-line)] bg-transparent text-[var(--film-cream)] hover:bg-white/5"
            >
              DVD
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={state === "saving" || state === "saved"}
              onClick={() => setAllFormats("bluray")}
              className="border-[var(--film-line)] bg-transparent text-[var(--film-cream)] hover:bg-white/5"
            >
              Blu-ray
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={state === "saving" || state === "saved"}
              onClick={() => setAllFormats("vhs")}
              className="border-[var(--film-line)] bg-transparent text-[var(--film-cream)] hover:bg-white/5"
            >
              VHS
            </Button>
          </div>

          <ul className="space-y-2">
            {entries.map((entry, index) => (
              <li
                key={index}
                className="flex flex-col gap-2 sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <Film className="size-4 shrink-0 text-[var(--film-amber)]/70" />
                  <Input
                    value={entry.title}
                    onChange={(e) => updateTitle(index, e.target.value)}
                    placeholder="Movie title"
                    className="h-10 border-[var(--film-line)] bg-[var(--film-panel)] text-[var(--film-cream)] placeholder:text-[var(--film-muted)]/60"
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
                    className="text-[var(--film-muted)] hover:text-red-300"
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={addBlankEntry}
              disabled={state === "saving" || state === "saved"}
              className="border-[var(--film-line)] bg-transparent text-[var(--film-cream)] hover:bg-white/5"
            >
              Add blank row
            </Button>
            <Button
              type="button"
              onClick={() => void saveTitles()}
              disabled={state === "saving" || state === "saved"}
              className="bg-[var(--film-amber)] text-[#1a1208] hover:bg-[var(--film-amber)]/90"
            >
              {state === "saving" ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Saving…
                </>
              ) : (
                "Add to library"
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={resetReview}
              className="text-[var(--film-muted)] hover:text-[var(--film-cream)]"
            >
              Start over
            </Button>
          </div>

          {saveMessage ? (
            <p className="rounded-lg border border-[var(--film-amber)]/30 bg-[var(--film-amber)]/10 px-4 py-3 text-sm text-[var(--film-cream)]">
              {saveMessage}{" "}
              <a href="/library" className="underline underline-offset-2">
                Open library
              </a>
            </p>
          ) : null}
        </section>
      )}
    </div>
  );
}
