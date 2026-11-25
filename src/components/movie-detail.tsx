"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, ExternalLink, Loader2, Trash2 } from "lucide-react";
import { useOperationConfirmation } from "@/components/operation-confirmation";
import { FormatSelect } from "@/components/format-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { confirmedRequest } from "@/lib/confirmed-request";
import { FORMAT_LABELS, type MediaFormat } from "@/lib/format";

type MovieDetail = {
  id: number;
  title: string;
  format: MediaFormat;
  source: "scan" | "manual";
  watched: boolean;
  watchedAt: string | number | Date | null;
  imdbId: string | null;
  imdbUrl: string | null;
  year: string | null;
  genres: string[];
  tags: string[];
  createdAt: string | number | Date;
};

function toDateInputValue(value: string | number | Date | null | undefined) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

function formatDisplayDate(value: string | number | Date | null | undefined) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function MovieDetailView({ movieId }: { movieId: number }) {
  const { confirm, dialog } = useOperationConfirmation();
  const [movie, setMovie] = useState<MovieDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState("");
  const [watchedDate, setWatchedDate] = useState("");

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/movies/${movieId}`);
      const data = (await res.json()) as { movie?: MovieDetail; error?: string };
      if (!res.ok) throw new Error(data.error || "Could not load movie.");
      if (!data.movie) throw new Error("Movie not found.");
      setMovie(data.movie);
      setWatchedDate(toDateInputValue(data.movie.watchedAt));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load movie.");
      setMovie(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [movieId]);

  async function patch(body: Record<string, unknown>) {
    setSaving(true);
    setError(null);
    try {
      const data = await confirmedRequest<{ movie: MovieDetail }>(
        `/api/movies/${movieId}`, "PATCH", body, confirm,
      );
      if (!data) return;
      if (data.movie) {
        setMovie(data.movie);
        setWatchedDate(toDateInputValue(data.movie.watchedAt));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  }

  async function removeMovie() {
    if (!movie) return;
    if (!window.confirm(`Delete “${movie.title}” from your library?`)) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/movies/${movieId}`, { method: "DELETE" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not delete.");
      window.location.href = "/library";
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete.");
      setSaving(false);
    }
  }

  function addTag() {
    if (!movie) return;
    const next = tagDraft.trim();
    if (!next) return;
    const tags = [...new Set([...movie.tags, next])];
    setTagDraft("");
    void patch({ tags });
  }

  function removeTag(name: string) {
    if (!movie) return;
    void patch({ tags: movie.tags.filter((t) => t !== name) });
  }

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-3xl items-center gap-2 px-5 py-16 text-[var(--film-muted)] sm:px-8">
        <Loader2 className="size-4 animate-spin text-[var(--film-amber)]" />
        Loading movie…
      </div>
    );
  }

  if (!movie) {
    return (
      <div className="mx-auto w-full max-w-3xl px-5 py-16 sm:px-8">
        <p className="text-red-200">{error ?? "Movie not found."}</p>
        <Link href="/library" className="mt-4 inline-block text-[var(--film-amber)] underline">
          Back to library
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-5 pb-16 sm:px-8">
      {dialog}
      <div className="animate-fade-up">
        <Link
          href="/library"
          className="inline-flex items-center gap-2 text-sm text-[var(--film-muted)] hover:text-[var(--film-cream)]"
        >
          <ArrowLeft className="size-4" />
          Library
        </Link>
        <h1 className="mt-4 font-[family-name:var(--font-display)] text-4xl tracking-[0.06em] text-[var(--film-cream)] sm:text-5xl">
          {movie.title}
        </h1>
        <p className="mt-2 text-sm text-[var(--film-muted)]">
          {movie.year ? `${movie.year} · ` : ""}
          {FORMAT_LABELS[movie.format]} · added {formatDisplayDate(movie.createdAt)}
        </p>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-950/40 px-4 py-3 text-sm text-red-200"
        >
          {error}
        </p>
      ) : null}

      <section className="animate-fade-up-delay space-y-6 rounded-2xl border border-[var(--film-line)] bg-[var(--film-panel)]/70 p-5 sm:p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-2 text-sm">
            <span className="text-[var(--film-muted)]">Format</span>
            <FormatSelect
              value={movie.format}
              onChange={(format) => void patch({ format })}
              disabled={saving}
              className="w-full"
            />
          </label>

          <div className="space-y-2 text-sm">
            <span className="text-[var(--film-muted)]">IMDb</span>
            {movie.imdbUrl ? (
              <a
                href={movie.imdbUrl}
                target="_blank"
                rel="noreferrer"
                className="flex h-10 items-center gap-2 rounded-lg border border-[var(--film-line)] px-3 text-[var(--film-cream)] hover:border-[var(--film-amber)]"
              >
                {movie.imdbId}
                <ExternalLink className="size-3.5 text-[var(--film-amber)]" />
              </a>
            ) : (
              <p className="flex h-10 items-center rounded-lg border border-dashed border-[var(--film-line)] px-3 text-[var(--film-muted)]">
                No IMDb match yet
                {!movie.imdbId ? " (set OMDB_API_KEY to auto-link)" : ""}
              </p>
            )}
          </div>
        </div>

        <div className="space-y-2 text-sm">
          <span className="text-[var(--film-muted)]">Genres</span>
          {movie.genres.length ? (
            <div className="flex flex-wrap gap-2">
              {movie.genres.map((genre) => (
                <span
                  key={genre}
                  className="rounded-md border border-[var(--film-line)] bg-black/20 px-2.5 py-1 text-[var(--film-cream)]"
                >
                  {genre}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-[var(--film-muted)]">
              No genres yet. Add an OMDb API key to pull them from IMDb.
            </p>
          )}
        </div>

        <div className="space-y-3 rounded-xl border border-[var(--film-line)] p-4">
          <label className="flex items-center gap-3 text-[var(--film-cream)]">
            <input
              type="checkbox"
              checked={movie.watched}
              disabled={saving}
              onChange={(e) =>
                void patch({
                  watched: e.target.checked,
                  watchedAt: e.target.checked
                    ? watchedDate || new Date().toISOString().slice(0, 10)
                    : null,
                })
              }
              className="size-4 accent-[var(--film-amber)]"
            />
            Watched
          </label>
          <label className="block space-y-2 text-sm">
            <span className="text-[var(--film-muted)]">Watched date (optional)</span>
            <Input
              type="date"
              value={watchedDate}
              disabled={saving || !movie.watched}
              onChange={(e) => setWatchedDate(e.target.value)}
              onBlur={() => {
                if (!movie.watched) return;
                void patch({
                  watched: true,
                  watchedAt: watchedDate || null,
                });
              }}
              className="h-10 border-[var(--film-line)] bg-[var(--film-ink)] text-[var(--film-cream)]"
            />
          </label>
        </div>

        <div className="space-y-3">
          <span className="text-sm text-[var(--film-muted)]">Tags</span>
          <div className="flex flex-wrap gap-2">
            {movie.tags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => removeTag(tag)}
                className="rounded-md border border-[var(--film-amber)]/30 bg-[var(--film-amber)]/10 px-2.5 py-1 text-sm text-[var(--film-cream)] hover:border-red-400/50"
                title="Remove tag"
              >
                {tag} ×
              </button>
            ))}
            {!movie.tags.length ? (
              <span className="text-sm text-[var(--film-muted)]">No tags yet</span>
            ) : null}
          </div>
          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              addTag();
            }}
          >
            <Input
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              placeholder="Add a tag"
              className="h-10 border-[var(--film-line)] bg-[var(--film-ink)] text-[var(--film-cream)] placeholder:text-[var(--film-muted)]/60"
            />
            <Button
              type="submit"
              disabled={saving || !tagDraft.trim()}
              className="bg-[var(--film-amber)] text-[#1a1208] hover:bg-[var(--film-amber)]/90"
            >
              Add tag
            </Button>
          </form>
        </div>

        <div className="flex flex-wrap gap-2 border-t border-[var(--film-line)] pt-4">
          <Button
            type="button"
            variant="outline"
            onClick={() => void removeMovie()}
            disabled={saving}
            className="border-red-500/40 bg-transparent text-red-200 hover:bg-red-950/40"
          >
            <Trash2 className="size-4" />
            Delete
          </Button>
          {saving ? (
            <span className="inline-flex items-center gap-2 text-sm text-[var(--film-muted)]">
              <Loader2 className="size-4 animate-spin" />
              Saving…
            </span>
          ) : null}
        </div>
      </section>
    </div>
  );
}
