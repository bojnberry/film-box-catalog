"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Loader2, Plus, Search, Trash2 } from "lucide-react";
import { BulkToolbar } from "@/components/bulk-toolbar";
import type { BulkAction } from "@/lib/bulk-actions";
import { useOperationConfirmation } from "@/components/operation-confirmation";
import { DispositionSelect } from "@/components/disposition-select";
import { DISPOSITIONS, DISPOSITION_LABELS, isDisposition } from "@/lib/disposition";
import { FormatSelect } from "@/components/format-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { confirmedRequest } from "@/lib/confirmed-request";
import { FORMAT_LABELS, MEDIA_FORMATS, type MediaFormat } from "@/lib/format";
import { isSortField, SORT_FIELDS, type OwnershipFilter } from "@/lib/library-options";
import type { LibraryMovie as Movie } from "@/lib/movies";
import { saveSortPreference, useSortPreference } from "@/lib/sort-preference";

type NamedItem = { id: number; name: string };

const filterSelectClass =
  "h-11 rounded-lg border border-input bg-card px-3 text-sm text-foreground outline-none focus-visible:border-primary";

export function LibraryWorkspace() {
  const { confirm, dialog } = useOperationConfirmation();
  const [query, setQuery] = useState("");
  const [formatFilter, setFormatFilter] = useState<MediaFormat | "all">("all");
  const [genreFilter, setGenreFilter] = useState("all");
  const urlParams = useSearchParams();
  const tagFilter = urlParams.get("tag")?.trim() ?? "";
  const dispositionParam = urlParams.get("disposition");
  const dispositionFilter = isDisposition(dispositionParam) ? dispositionParam : "all";
  const [ownershipFilter, setOwnershipFilter] = useState<OwnershipFilter | "all">("all");
  const { sort, direction } = useSortPreference();
  const [revision, setRevision] = useState(0);
  const [labelRevision, setLabelRevision] = useState(0);
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [results, setResults] = useState<{ key: string; movies: Movie[]; error?: string }>();
  const [genres, setGenres] = useState<NamedItem[]>([]);
  const [tags, setTags] = useState<NamedItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [manualTitle, setManualTitle] = useState("");
  const [manualFormat, setManualFormat] = useState<MediaFormat>("unknown");
  const [importFile, setImportFile] = useState<File>();
  const [importMessage, setImportMessage] = useState<string>();
  const importInput = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const params = new URLSearchParams({ sort, direction });
  if (query.trim()) params.set("q", query.trim());
  if (formatFilter !== "all") params.set("format", formatFilter);
  if (genreFilter !== "all") params.set("genre", genreFilter);
  if (tagFilter) params.set("tag", tagFilter);
  if (dispositionFilter !== "all") params.set("disposition", dispositionFilter);
  if (ownershipFilter !== "all") params.set("ownership", ownershipFilter);
  const search = params.toString();
  const requestKey = `${revision}:${search}`;
  const loading = results?.key !== requestKey;
  const movies = loading ? [] : results.movies;
  const selectedIds = movies.filter((movie) => selected.has(movie.id)).map((movie) => movie.id);
  const allSelected = movies.length > 0 && selectedIds.length === movies.length;
  const hasFilters = Boolean(query.trim() || tagFilter) || [formatFilter, genreFilter, ownershipFilter, dispositionFilter]
    .some((value) => value !== "all");

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    async function load() {
      try {
        const response = await fetch(`/api/movies?${search}`, { signal });
        const data = await response.json() as { movies?: Movie[]; error?: string };
        if (!response.ok) throw new Error(data.error || "Could not load library.");
        if (!signal.aborted) {
          const matches = data.movies ?? [];
          setResults({ key: requestKey, movies: matches });
          const ids = new Set(matches.map((movie) => movie.id));
          setSelected((previous) => new Set([...previous].filter((id) => ids.has(id))));
        }
      } catch (cause) {
        if (!signal.aborted) setResults({
          key: requestKey,
          movies: [],
          error: cause instanceof Error ? cause.message : "Could not load library.",
        });
      }
    }
    void load();
    return () => controller.abort();
  }, [requestKey, search]);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    async function loadLabels() {
      try {
        const [genreRes, tagRes] = await Promise.all([
          fetch("/api/genres", { signal }),
          fetch("/api/tags", { signal }),
        ]);
        const genreData = await genreRes.json() as { genres?: NamedItem[] };
        const tagData = await tagRes.json() as { tags?: NamedItem[] };
        if (!signal.aborted) {
          if (genreRes.ok) setGenres(genreData.genres ?? []);
          if (tagRes.ok) setTags(tagData.tags ?? []);
        }
      } catch (cause) {
        if (!signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load filters.");
      }
    }
    void loadLabels();
    return () => controller.abort();
  }, [labelRevision]);

  function refresh() {
    setRevision((previous) => previous + 1);
  }

  function changeFilter() {
    setSelected(new Set());
    setError(null);
    refresh();
  }

  function changeTagFilter(tag: string) {
    const url = new URL(window.location.href);
    if (tag) url.searchParams.set("tag", tag);
    else url.searchParams.delete("tag");
    window.history.replaceState(null, "", url);
    changeFilter();
  }

  function changeDispositionFilter(value: string) {
    const url = new URL(window.location.href);
    if (isDisposition(value)) url.searchParams.set("disposition", value);
    else url.searchParams.delete("disposition");
    window.history.replaceState(null, "", url);
    changeFilter();
  }

  function toggleSelected(id: number, checked: boolean) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function mutate(action: () => Promise<boolean>) {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      if (await action()) {
        refresh();
        setLabelRevision((previous) => previous + 1);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save changes.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function importLibrary() {
    if (!importFile) return;
    const file = importFile;
    return mutate(async () => {
      setImportMessage(undefined);
      const response = await fetch("/api/movies/import", { method: "POST", body: file });
      const data = await response.json() as { importedCount?: number; error?: string };
      if (!response.ok) throw new Error(data.error || "Could not import library CSV.");
      const count = data.importedCount ?? 0;
      setImportMessage(count ? `Imported ${count} ${count === 1 ? "copy" : "copies"}.` : "This CSV contains no copies.");
      setImportFile(undefined);
      if (importInput.current) importInput.current.value = "";
      return count > 0;
    });
  }

  function addManual() {
    const title = manualTitle.trim();
    if (!title) return;
    return mutate(async () => {
      const data = await confirmedRequest<{ insertedCount: number }>(
        "/api/movies", "POST", {
          movies: [{ title, format: manualFormat }],
          source: "manual",
        }, confirm,
      );
      if (!data) return false;
      if (data.insertedCount === 0) throw new Error("Enter a valid movie title.");
      setManualTitle("");
      return true;
    });
  }

  function patchMovie(id: number, body: Record<string, unknown>) {
    return mutate(async () => Boolean(await confirmedRequest(
      `/api/movies/${id}`, "PATCH", body, confirm,
    )));
  }

  function removeMovie({ id, title, format }: Movie) {
    if (savingRef.current || !window.confirm(`Delete the ${FORMAT_LABELS[format]} copy of “${title}” from your library?`)) return;
    return mutate(async () => {
      const response = await fetch(`/api/movies/${id}`, { method: "DELETE" });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "Could not delete.");
      return true;
    });
  }

  function applyBulk(action: BulkAction) {
    if (loading || !selectedIds.length) return;
    return mutate(async () => {
      const data = await confirmedRequest<{ affectedCount: number }>(
        "/api/movies/bulk", "POST", { ids: selectedIds, action }, confirm,
      );
      if (!data) return false;
      setSelected(new Set());
      return true;
    });
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-5 pb-16 sm:px-8">
      {dialog}
      <section className="animate-fade-up">
        <h1 className="font-[family-name:var(--font-display)] text-4xl tracking-[0.06em] text-foreground sm:text-5xl">
          Library
        </h1>
        <p className="mt-3 max-w-xl text-base text-muted-foreground sm:text-lg">
          Search and filter by format, genre, tag, or selling status. Open a title for IMDb,
          watched status, and more.
        </p>
        <a
          href="/api/movies/export"
          download
          className="mt-4 inline-flex min-h-9 items-center rounded-lg border border-input bg-card px-3 text-sm font-medium text-foreground hover:bg-hover-surface"
        >
          Export library as CSV
        </a>
        <Link href="/sales" className="ml-2 mt-4 inline-flex min-h-9 items-center rounded-lg border border-input bg-card px-3 text-sm font-medium text-primary hover:bg-hover-surface">Sales &amp; proceeds</Link>
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-medium text-primary">Import library CSV</summary>
          <form className="mt-2 space-y-2" onSubmit={(event) => {
            event.preventDefault();
            void importLibrary();
          }}>
            <p className="text-sm text-muted-foreground">
              Choose a library export. Import adds every copy in the file and leaves existing copies in place.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={importInput}
                type="file"
                aria-label="Choose library CSV"
                accept=".csv,text/csv"
                className="max-w-full text-sm text-foreground"
                disabled={saving}
                onChange={(event) => {
                  setImportFile(event.target.files?.[0]);
                  setImportMessage(undefined);
                }}
              />
              <Button type="submit" disabled={!importFile || saving}>Import copies</Button>
            </div>
            {importMessage && <p role="status" className="text-sm text-success">{importMessage}</p>}
          </form>
        </details>
      </section>

      <section className="animate-fade-up-delay space-y-4">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => { setQuery(e.target.value); changeFilter(); }}
            placeholder="Search titles or edition details…"
            className="h-11 border-input bg-card pl-10 text-foreground placeholder:text-muted-foreground"
            aria-label="Search movies"
          />
        </div>

        <div className="grid gap-2 sm:grid-cols-3">
          <select
            value={formatFilter}
            onChange={(e) => {
              setFormatFilter(e.target.value as MediaFormat | "all");
              changeFilter();
            }}
            aria-label="Filter by format"
            className={filterSelectClass}
          >
            <option value="all">All formats</option>
            <option value="dvd">{FORMAT_LABELS.dvd}</option>
            <option value="bluray">{FORMAT_LABELS.bluray}</option>
            <option value="vhs">{FORMAT_LABELS.vhs}</option>
            <option value="unknown">{FORMAT_LABELS.unknown}</option>
          </select>

          <select
            value={genreFilter}
            onChange={(e) => { setGenreFilter(e.target.value); changeFilter(); }}
            aria-label="Filter by genre"
            className={filterSelectClass}
          >
            <option value="all">All genres</option>
            {genres.map((genre) => (
              <option key={genre.id} value={genre.name}>
                {genre.name}
              </option>
            ))}
          </select>

          <select
            value={tagFilter}
            onChange={(event) => changeTagFilter(event.target.value)}
            aria-label="Filter by tag"
            className={filterSelectClass}
          >
            <option value="">All tags</option>
            {tagFilter && !tags.some(({ name }) => name === tagFilter) && (
              <option value={tagFilter}>{tagFilter}</option>
            )}
            {tags.map((tag) => (
              <option key={tag.id} value={tag.name}>
                {tag.name}
              </option>
            ))}
          </select>
          <select
            value={ownershipFilter}
            onChange={(e) => {
              setOwnershipFilter(e.target.value as OwnershipFilter | "all");
              changeFilter();
            }}
            aria-label="Filter by ownership"
            className={filterSelectClass}
          >
            <option value="all">Any ownership</option>
            <option value="same-format">Multiple copies in this format</option>
            <option value="multiple-formats">Owned in multiple formats</option>
          </select>
          <select
            value={dispositionFilter}
            onChange={(event) => changeDispositionFilter(event.target.value)}
            aria-label="Filter by selling status"
            className={filterSelectClass}
          >
            <option value="all">Any selling status</option>
            {DISPOSITIONS.map((status) => <option key={status} value={status}>{DISPOSITION_LABELS[status]}</option>)}
          </select>
          <select
            value={sort}
            onChange={(e) => {
              const value = e.target.value;
              if (isSortField(value)) {
                saveSortPreference(value, direction);
                refresh();
              }
            }}
            aria-label="Sort by"
            className={filterSelectClass}
          >
            {Object.entries(SORT_FIELDS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
          <select
            value={direction}
            onChange={(e) => {
              saveSortPreference(sort, e.target.value === "desc" ? "desc" : "asc");
              refresh();
            }}
            aria-label="Sort direction"
            className={filterSelectClass}
          >
            <option value="asc">Ascending</option>
            <option value="desc">Descending</option>
          </select>
        </div>

        {ownershipFilter === "same-format" && (
          <p className="text-sm text-muted-foreground">
            Includes possible matches when film identity is uncertain.
          </p>
        )}

        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            void addManual();
          }}
        >
          <Input
            value={manualTitle}
            onChange={(e) => setManualTitle(e.target.value)}
            placeholder="Add a title manually"
            className="h-10 border-input bg-card text-foreground placeholder:text-muted-foreground"
          />
          <FormatSelect
            value={manualFormat}
            onChange={setManualFormat}
            className="w-full sm:w-32"
          />
          <Button
            type="submit"
            disabled={saving}
            className="bg-primary text-primary-foreground hover:bg-primary-hover"
          >
            <Plus className="size-4" />
            Add
          </Button>
        </form>

        {error || (!loading && results.error) ? (
          <p
            role="alert"
            className="rounded-lg border border-danger-border bg-danger-surface px-4 py-3 text-sm text-destructive"
          >
            {error ?? results?.error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-3 text-sm text-foreground">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              ref={(input) => { if (input) input.indeterminate = !allSelected && selectedIds.length > 0; }}
              checked={allSelected}
              disabled={saving || !movies.length}
              onChange={(event) => setSelected(new Set(
                event.target.checked ? movies.map((movie) => movie.id) : [],
              ))}
              className="size-4 accent-primary"
            />
            Select all matching
          </label>
          <span aria-live="polite">{loading ? selected.size : selectedIds.length} selected</span>
          <Button type="button" variant="ghost" disabled={saving || !selected.size}
            onClick={() => setSelected(new Set())}>
            Deselect all
          </Button>
        </div>

        {selected.size > 0 && (
          <>
          <p className="text-sm text-muted-foreground">Format and selling status edits affect every film in a shared case. Removing a film leaves its companions in the library.</p>
          <BulkToolbar disabled={saving || loading || !selectedIds.length} onApply={(action) => void applyBulk(action)} />
          </>
        )}

        {loading ? (
          <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin text-primary" />
            Loading library…
          </div>
        ) : movies.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border px-6 py-14 text-center">
            <p className="font-[family-name:var(--font-display)] text-xl tracking-[0.1em] text-foreground uppercase">
              {hasFilters
                ? "No matches"
                : "Shelf is empty"}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              {hasFilters
                ? "Try another search or clear filters."
                : "Scan a photo on the home page, or add a title above."}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card/70">
            {movies.map((movie) => (
              <li
                key={movie.id}
                data-selected={selected.has(movie.id)}
                className="flex flex-col gap-3 px-4 py-3 transition-colors hover:bg-hover-surface data-[selected=true]:bg-selected-surface"
              >
                <div className="flex flex-wrap items-start gap-3">
                  <input
                    type="checkbox"
                    checked={selected.has(movie.id)}
                    disabled={saving}
                    onChange={(event) => toggleSelected(movie.id, event.target.checked)}
                    className="mt-1 size-4 shrink-0 accent-primary"
                    aria-label={`Select ${movie.title} (${FORMAT_LABELS[movie.format]}, copy ${movie.id})`}
                  />
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/library/${movie.id}`}
                      className="block truncate text-foreground hover:text-primary hover:underline"
                    >
                      {movie.title}{movie.caseId && " · Multi-film case"}{movie.year ? ` (${movie.year})` : ""}
                    </Link>
                    {(movie.editionName || movie.distributor || movie.barcode || movie.catalogueNumber || movie.region) && (
                      <p className="mt-1 break-words text-xs text-muted-foreground">
                        {[movie.editionName, movie.distributor, movie.catalogueNumber,
                          movie.barcode, movie.region && `Region ${movie.region}`].filter(Boolean).join(" · ")}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-muted-foreground">
                      {movie.genres.length
                        ? movie.genres.join(" · ")
                        : "No genre yet"}
                      {movie.tags.length
                        ? ` · ${movie.tags.map((t) => `#${t}`).join(" ")}`
                        : ""}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {MEDIA_FORMATS.filter((format) => movie.ownership.confirmed[format] > 0)
                        .map((format) => `${movie.ownership.confirmed[format]} ${FORMAT_LABELS[format]}`)
                        .join(" · ")}
                    </p>
                    {Object.values(movie.ownership.possible).some(Boolean) && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Possible matches · {MEDIA_FORMATS
                          .filter((format) => movie.ownership.possible[format] > 0)
                          .map((format) => `${movie.ownership.possible[format]} ${FORMAT_LABELS[format]}`)
                          .join(" · ")}
                      </p>
                    )}
                  </div>

                  <div className="ml-7 flex w-full flex-wrap items-center gap-2 sm:ml-0 sm:w-auto">
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={saving}
                      aria-pressed={movie.watched}
                      aria-label={`Watched ${movie.title}`}
                      onClick={() => void patchMovie(movie.id, {
                        watched: !movie.watched,
                        watchedAt: movie.watched ? null : new Date().toISOString().slice(0, 10),
                      })}
                    >
                      {movie.watched ? "Watched" : "Unwatched"}
                    </Button>
                    <DispositionSelect value={movie.disposition} disabled={saving}
                      label={`Selling status for ${movie.title}${movie.caseId ? " (entire case)" : ""}`}
                      onChange={(disposition) => void patchMovie(movie.id, { disposition })} />
                    <FormatSelect
                      disabled={saving}
                      value={movie.format ?? "unknown"}
                      onChange={(format) => void patchMovie(movie.id, { format })}
                      className="w-28"
                      aria-label={`Format for ${movie.title}`}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={saving}
                      aria-label={`Delete ${movie.title}`}
                      onClick={() => void removeMovie(movie)}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
