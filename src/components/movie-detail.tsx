"use client";

import { SplitFilms } from "@/components/split-films";
import { MoviePicker } from "@/components/movie-picker";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, ExternalLink, Loader2, Trash2 } from "lucide-react";
import { useOperationConfirmation } from "@/components/operation-confirmation";
import { DispositionSelect } from "@/components/disposition-select";
import type { Disposition } from "@/lib/disposition";
import { FormatSelect } from "@/components/format-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { confirmedRequest } from "@/lib/confirmed-request";
import { EDITION_FIELDS, type EditionDetails } from "@/lib/edition";
import { FORMAT_LABELS, type MediaFormat } from "@/lib/format";

type MovieDetail = EditionDetails & {
  caseId?: string | null;
  disposition: Disposition;
  companions?: { id: number; title: string }[];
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
  const [editionDraft, setEditionDraft] = useState<Partial<EditionDetails>>({});
  const [imdbDraft, setImdbDraft] = useState("");
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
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
      setTitleDraft(null);
      setImdbDraft("");
      setEditionDraft({});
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
        if (typeof body.imdbId === "string") setImdbDraft("");
        if (typeof body.title === "string") setTitleDraft(null);
        if (EDITION_FIELDS.some(([key]) => key in body)) setEditionDraft({});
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
    if (!movie || saving || !window.confirm(`Remove the tag “${name}” from “${movie.title}”?`)) return;
    void patch({ tags: movie.tags.filter((t) => t !== name) });
  }

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-3xl items-center gap-2 px-5 py-16 text-muted-foreground sm:px-8">
        <Loader2 className="size-4 animate-spin text-primary" />
        Loading movie…
      </div>
    );
  }

  if (!movie) {
    return (
      <div className="mx-auto w-full max-w-3xl px-5 py-16 sm:px-8">
        <p className="text-destructive">{error ?? "Movie not found."}</p>
        <Link href="/library" className="mt-4 inline-block text-primary underline">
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
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          Library
        </Link>
        <h1 className="mt-4 font-[family-name:var(--font-display)] text-4xl tracking-[0.06em] text-foreground sm:text-5xl">
          {movie.title}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {movie.year ? `${movie.year} · ` : ""}
          {FORMAT_LABELS[movie.format]} · added {formatDisplayDate(movie.createdAt)}
        </p>
      </div>

      {movie.caseId ? (
        <section className="rounded-xl border border-border bg-card p-4">
          <h2 className="font-semibold">Multi-film case</h2>
          <p>Format, edition and selling status edits apply to this entire case. Watched status and deletion apply only to this film.</p>
          {movie.companions?.map(other => (
            <Link key={other.id} className="block py-2 text-primary underline" href={`/library/${other.id}`}>{other.title}</Link>
          ))}
        </section>
      ) : <SplitFilms title={movie.title} format={movie.format} existingId={movie.id}
        disabled={saving} onSaved={() => window.location.reload()} />}

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
        <div>
          <h2 className="font-semibold">Keep or sell</h2>
          <p className="text-sm text-muted-foreground">{movie.caseId ? "Applies to the entire physical case." : "Applies only to this physical copy."}</p>
          {movie.disposition === "sell" && <Link href="/sales" className="text-sm text-primary underline">Go to selling list</Link>}
        </div>
        <DispositionSelect value={movie.disposition} disabled={saving} label="Selling status"
          onChange={(disposition) => void patch({ disposition })} />
      </section>

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-danger-border bg-danger-surface px-4 py-3 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      <section className="animate-fade-up-delay space-y-6 rounded-2xl border border-border bg-card/70 p-5 sm:p-6">
        <form className="space-y-2" onSubmit={(event) => {
          event.preventDefault();
          const title = titleDraft?.trim();
          if (!saving && title && title !== movie.title) void patch({ title });
        }}>
          <label htmlFor="copy-title" className="text-sm text-muted-foreground">Title</label>
          <div className="flex flex-wrap gap-2">
            <Input
              id="copy-title"
              className="h-10 min-w-48 flex-1 border-input bg-background"
              value={titleDraft ?? movie.title}
              onChange={(event) => setTitleDraft(event.target.value)}
              disabled={saving}
              required
            />
            <Button type="submit" disabled={saving || !titleDraft?.trim() || titleDraft.trim() === movie.title}>
              Save title
            </Button>
          </div>
        </form>
        <form className="space-y-3 border-t border-border pt-4" onSubmit={(event) => {
          event.preventDefault();
          if (!saving && Object.keys(editionDraft).length) void patch(editionDraft);
        }}>
          <h2 className="font-semibold text-foreground">Edition details</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {EDITION_FIELDS.map(([key, , label]) => {
              const value = editionDraft[key] ?? movie[key] ?? "";
              return (
                <label key={key} className={`space-y-1 text-sm text-muted-foreground ${key === "editionNotes" ? "sm:col-span-2" : ""}`}>
                  <span>{label}</span>
                  {key === "editionNotes" ? (
                    <textarea
                      className="block min-h-20 w-full rounded-lg border border-input bg-background p-2 text-foreground"
                      value={value}
                      disabled={saving}
                      onChange={(event) => setEditionDraft({ ...editionDraft, [key]: event.target.value })}
                    />
                  ) : (
                    <Input
                      className="h-10 border-input bg-background text-foreground"
                      value={value}
                      disabled={saving}
                      onChange={(event) => setEditionDraft({ ...editionDraft, [key]: event.target.value })}
                    />
                  )}
                </label>
              );
            })}
          </div>
          <Button type="submit" disabled={saving || !Object.keys(editionDraft).length}>Save edition details</Button>
        </form>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-2 text-sm">
            <span className="text-muted-foreground">Format</span>
            <FormatSelect
              value={movie.format}
              onChange={(format) => void patch({ format })}
              disabled={saving}
              className="w-full"
            />
          </label>

          <div className="space-y-2 text-sm">
            <span className="text-muted-foreground">IMDb</span>
            {movie.imdbUrl ? (
              <a
                href={movie.imdbUrl}
                target="_blank"
                rel="noreferrer"
                className="flex h-10 items-center gap-2 rounded-lg border border-border px-3 text-foreground hover:border-primary"
              >
                {movie.imdbId}
                <ExternalLink className="size-3.5 text-primary" />
              </a>
            ) : (
              <p className="flex h-10 items-center rounded-lg border border-dashed border-border px-3 text-muted-foreground">
                No IMDb match yet
              </p>
            )}
            <MoviePicker title={movie.title} disabled={saving} existing
              onPick={imdbId => { if (imdbId) void patch({ imdbId }); }} />
            <p className="text-sm text-muted-foreground">Changing the match replaces the year and genres, including custom genres. Your title, tags, watched history and edition stay intact.</p>
            <form className="space-y-2" onSubmit={(event) => {
              event.preventDefault();
              if (!saving && imdbDraft.trim()) void patch({ imdbId: imdbDraft.trim() });
            }}>
              <label htmlFor="imdb-title-reference" className="block text-muted-foreground">
                IMDb title URL or ID
              </label>
              <Input
                id="imdb-title-reference"
                className="h-10 border-input bg-background"
                value={imdbDraft}
                placeholder={movie.imdbId ?? "https://www.imdb.com/title/…"}
                onChange={(event) => setImdbDraft(event.target.value)}
                disabled={saving}
              />
              <Button type="submit" variant="outline" disabled={saving || !imdbDraft.trim()}>
                {movie.imdbId ? "Update IMDb link" : "Link IMDb title"}
              </Button>
            </form>
          </div>
        </div>

        <div className="space-y-2 text-sm">
          <span className="text-muted-foreground">Genres</span>
          {movie.genres.length ? (
            <div className="flex flex-wrap gap-2">
              {movie.genres.map((genre) => (
                <span
                  key={genre}
                  className="rounded-md border border-border bg-background/70 px-2.5 py-1 text-foreground"
                >
                  {genre}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-muted-foreground">
              No genres yet. Add an OMDb API key to pull them from IMDb.
            </p>
          )}
        </div>

        <div className="space-y-3 rounded-xl border border-border p-4">
          <label className="flex items-center gap-3 text-foreground">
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
              className="size-4 accent-primary"
            />
            Watched
          </label>
          <label className="block space-y-2 text-sm">
            <span className="text-muted-foreground">Watched date (optional)</span>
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
              className="h-10 border-input bg-background text-foreground"
            />
          </label>
        </div>

        <div className="space-y-3">
          <span className="text-sm text-muted-foreground">Tags</span>
          <div className="flex flex-wrap gap-2">
            {movie.tags.map((tag) => (
              <span key={tag} className="inline-flex items-stretch rounded-md border border-primary/30 bg-primary/10 text-sm">
                <Link
                  href={{ pathname: "/library", query: { tag } }}
                  className="inline-flex min-h-11 items-center px-3 text-foreground hover:underline"
                >
                  {tag}
                </Link>
                <button
                  type="button"
                  onClick={() => removeTag(tag)}
                  disabled={saving}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center border-l border-primary/30 text-muted-foreground hover:bg-hover-surface hover:text-destructive disabled:opacity-50"
                  aria-label={`Remove tag ${tag}`}
                  title={`Remove tag ${tag}`}
                >
                  <span aria-hidden="true">×</span>
                </button>
              </span>
            ))}
            {!movie.tags.length ? (
              <span className="text-sm text-muted-foreground">No tags yet</span>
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
              className="h-10 border-input bg-background text-foreground placeholder:text-muted-foreground"
            />
            <Button
              type="submit"
              disabled={saving || !tagDraft.trim()}
              className="bg-primary text-primary-foreground hover:bg-primary-hover"
            >
              Add tag
            </Button>
          </form>
        </div>

        <div className="flex flex-wrap gap-2 border-t border-border pt-4">
          <Button
            type="button"
            variant="outline"
            onClick={() => void removeMovie()}
            disabled={saving}
            className="border-danger-border bg-transparent text-destructive hover:bg-danger-surface"
          >
            <Trash2 className="size-4" />
            Delete
          </Button>
          {saving ? (
            <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Saving…
            </span>
          ) : null}
        </div>
      </section>
    </div>
  );
}
