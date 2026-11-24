"use client";

import { useDeferredValue, useEffect, useState, useTransition } from "react";
import { Loader2, Plus, Search, Trash2 } from "lucide-react";
import { FormatSelect } from "@/components/format-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FORMAT_LABELS, type MediaFormat } from "@/lib/format";

type Movie = {
  id: number;
  title: string;
  format: MediaFormat;
  source: "scan" | "manual";
  createdAt: string | number | Date;
};

export function LibraryWorkspace() {
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [formatFilter, setFormatFilter] = useState<MediaFormat | "all">("all");
  const deferredFormat = useDeferredValue(formatFilter);
  const [movies, setMovies] = useState<Movie[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [manualTitle, setManualTitle] = useState("");
  const [manualFormat, setManualFormat] = useState<MediaFormat>("unknown");
  const [isPending, startTransition] = useTransition();

  async function loadMovies(q: string, format: MediaFormat | "all") {
    setError(null);
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (format !== "all") params.set("format", format);
      const res = await fetch(`/api/movies?${params.toString()}`);
      const data = (await res.json()) as { movies?: Movie[]; error?: string };
      if (!res.ok) throw new Error(data.error || "Could not load library.");
      setMovies(data.movies ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load library.");
      setMovies([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    startTransition(() => {
      void loadMovies(deferredQuery, deferredFormat);
    });
  }, [deferredQuery, deferredFormat]);

  async function addManual() {
    const title = manualTitle.trim();
    if (!title) return;
    setError(null);
    try {
      const res = await fetch("/api/movies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          movies: [{ title, format: manualFormat }],
          source: "manual",
        }),
      });
      const data = (await res.json()) as {
        insertedCount?: number;
        skippedCount?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Could not add title.");
      if ((data.insertedCount ?? 0) === 0) {
        setError("That title + format is already in your library.");
      } else {
        setManualTitle("");
        await loadMovies(query, formatFilter);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add title.");
    }
  }

  async function changeFormat(id: number, format: MediaFormat) {
    setError(null);
    try {
      const res = await fetch(`/api/movies/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format }),
      });
      const data = (await res.json()) as { movie?: Movie; error?: string };
      if (!res.ok) throw new Error(data.error || "Could not update format.");
      if (data.movie) {
        setMovies((prev) =>
          prev.map((m) => (m.id === id ? { ...m, format: data.movie!.format } : m)),
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update format.");
    }
  }

  async function removeMovie(id: number) {
    setError(null);
    try {
      const res = await fetch(`/api/movies/${id}`, { method: "DELETE" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not delete.");
      setMovies((prev) => prev.filter((m) => m.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete.");
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-5 pb-16 sm:px-8">
      <section className="animate-fade-up">
        <h1 className="font-[family-name:var(--font-display)] text-4xl tracking-[0.06em] text-[var(--film-cream)] sm:text-5xl">
          Library
        </h1>
        <p className="mt-3 max-w-xl text-base text-[var(--film-muted)] sm:text-lg">
          Search by title and filter by DVD, Blu-ray, or VHS.
        </p>
      </section>

      <section className="animate-fade-up-delay space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--film-muted)]" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search titles…"
              className="h-11 border-[var(--film-line)] bg-[var(--film-panel)] pl-10 text-[var(--film-cream)] placeholder:text-[var(--film-muted)]/60"
              aria-label="Search movies"
            />
          </div>
          <select
            value={formatFilter}
            onChange={(e) =>
              setFormatFilter(e.target.value as MediaFormat | "all")
            }
            aria-label="Filter by format"
            className="h-11 rounded-lg border border-[var(--film-line)] bg-[var(--film-panel)] px-3 text-sm text-[var(--film-cream)] outline-none focus-visible:border-[var(--film-amber)] sm:w-40"
          >
            <option value="all">All formats</option>
            <option value="dvd">{FORMAT_LABELS.dvd}</option>
            <option value="bluray">{FORMAT_LABELS.bluray}</option>
            <option value="vhs">{FORMAT_LABELS.vhs}</option>
            <option value="unknown">{FORMAT_LABELS.unknown}</option>
          </select>
        </div>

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
            className="h-10 border-[var(--film-line)] bg-[var(--film-panel)] text-[var(--film-cream)] placeholder:text-[var(--film-muted)]/60"
          />
          <FormatSelect
            value={manualFormat}
            onChange={setManualFormat}
            className="w-full sm:w-32"
          />
          <Button
            type="submit"
            className="bg-[var(--film-amber)] text-[#1a1208] hover:bg-[var(--film-amber)]/90"
          >
            <Plus className="size-4" />
            Add
          </Button>
        </form>

        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-red-500/30 bg-red-950/40 px-4 py-3 text-sm text-red-200"
          >
            {error}
          </p>
        ) : null}

        {loading || isPending ? (
          <div className="flex items-center gap-2 py-10 text-sm text-[var(--film-muted)]">
            <Loader2 className="size-4 animate-spin text-[var(--film-amber)]" />
            Loading library…
          </div>
        ) : movies.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--film-line)] px-6 py-14 text-center">
            <p className="font-[family-name:var(--font-display)] text-xl tracking-[0.1em] text-[var(--film-cream)] uppercase">
              {query.trim() || formatFilter !== "all"
                ? "No matches"
                : "Shelf is empty"}
            </p>
            <p className="mt-2 text-sm text-[var(--film-muted)]">
              {query.trim() || formatFilter !== "all"
                ? "Try another search or format filter."
                : "Scan a photo on the home page, or add a title above."}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--film-line)] overflow-hidden rounded-2xl border border-[var(--film-line)] bg-[var(--film-panel)]/70">
            {movies.map((movie) => (
              <li
                key={movie.id}
                className="flex flex-col gap-2 px-4 py-3 transition-colors hover:bg-white/[0.03] sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[var(--film-cream)]">{movie.title}</p>
                  <p className="text-xs tracking-wide text-[var(--film-muted)] uppercase">
                    {movie.source}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <FormatSelect
                    value={movie.format ?? "unknown"}
                    onChange={(format) => void changeFormat(movie.id, format)}
                    className="w-full sm:w-32"
                    aria-label={`Format for ${movie.title}`}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${movie.title}`}
                    onClick={() => void removeMovie(movie.id)}
                    className="shrink-0 text-[var(--film-muted)] hover:text-red-300"
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
