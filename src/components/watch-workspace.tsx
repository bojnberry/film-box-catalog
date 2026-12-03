"use client";

import Link from "next/link";
import { Shuffle } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { FORMAT_LABELS, MEDIA_FORMATS, type MediaFormat } from "@/lib/format";
import { SHORTLIST_SIZE } from "@/lib/recommendations";

type Pick = {
  id: number;
  title: string;
  year: string | null;
  format: MediaFormat;
  watched: boolean;
  genres: string[];
  tags: string[];
};

type Label = { id: number; name: string };
const selectClass = "mt-1 h-10 w-full rounded-lg border border-input bg-card px-2 text-foreground";

export function WatchWorkspace() {
  const [watched, setWatched] = useState("");
  const [format, setFormat] = useState("");
  const [genre, setGenre] = useState("");
  const [tag, setTag] = useState("");
  const [facets, setFacets] = useState<{ genres: Label[]; tags: Label[] }>({ genres: [], tags: [] });
  const [facetError, setFacetError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ revision: number; movies?: Pick[]; error?: string }>();
  const current = result?.revision === revision ? result : undefined;
  const activeFilters = Boolean(watched || format || genre || tag);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    // Use a single controller for all filter requests and ignore stale results.
    void Promise.all([
      fetch("/api/genres", { signal }),
      fetch("/api/tags", { signal }),
    ]).then(async ([genreResponse, tagResponse]) => {
      if (!genreResponse.ok || !tagResponse.ok) throw new Error("Filters unavailable");
      const [{ genres }, { tags }] = await Promise.all([genreResponse.json(), tagResponse.json()]);
      if (!signal.aborted) setFacets({ genres, tags });
    }).catch(() => {
      if (!signal.aborted) setFacetError(true);
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({ watched, format, genre, tag })) {
      if (value) params.set(key, value);
    }
    void fetch(`/api/movies/recommendations?${params}`, { signal })
      .then(async (response) => {
        const data = await response.json() as { movies?: Pick[]; error?: string };
        if (!response.ok) throw new Error(data.error || "Could not load movie recommendations.");
        if (!signal.aborted) setResult({ revision, movies: data.movies ?? [] });
      }).catch((error: unknown) => {
        if (!signal.aborted) setResult({
          revision,
          error: error instanceof Error ? error.message : "Could not load movie recommendations.",
        });
      });
    return () => controller.abort();
  }, [watched, format, genre, tag, revision]);

  function reroll() {
    setRevision((previous) => previous + 1);
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-5 pb-16 sm:px-8">
      <h1 className="font-[family-name:var(--font-display)] text-4xl tracking-[0.06em] text-foreground sm:text-5xl">
        Let’s Watch Something
      </h1>
      <form className="space-y-4 rounded-xl border border-border bg-card p-4"
        onSubmit={(event) => { event.preventDefault(); reroll(); }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-muted-foreground">
            Watched status
            <select className={selectClass} value={watched} onChange={(event) => { setWatched(event.target.value); reroll(); }}>
              <option value="">Any watched status</option>
              <option value="false">Unwatched</option>
              <option value="true">Watched</option>
            </select>
          </label>
          <label className="text-sm text-muted-foreground">
            Media format
            <select className={selectClass} value={format} onChange={(event) => { setFormat(event.target.value); reroll(); }}>
              <option value="">All formats</option>
              {MEDIA_FORMATS.map((value) => <option key={value} value={value}>{FORMAT_LABELS[value]}</option>)}
            </select>
          </label>
          <label className="text-sm text-muted-foreground">
            Genre
            <select className={selectClass} value={genre} onChange={(event) => { setGenre(event.target.value); reroll(); }}>
              <option value="">All genres</option>
              {facets.genres.map(({ id, name }) => <option key={id}>{name}</option>)}
            </select>
          </label>
          <label className="text-sm text-muted-foreground">
            Tag
            <select className={selectClass} value={tag} onChange={(event) => { setTag(event.target.value); reroll(); }}>
              <option value="">All tags</option>
              {facets.tags.map(({ id, name }) => <option key={id}>{name}</option>)}
            </select>
          </label>
        </div>
        {facetError && <p role="alert" className="text-sm text-destructive">Genre and tag filters could not be loaded.</p>}
        <Button type="submit" disabled={!current}><Shuffle aria-hidden="true" /> Shuffle picks</Button>
      </form>

      <section aria-label="Movie recommendations" aria-busy={!current} aria-live="polite">
        {!current && <p className="text-muted-foreground">Picking movies…</p>}
        {current?.error && <p role="alert" className="text-destructive">{current.error}</p>}
        {current?.movies && (
          current.movies.length ? (
            <>
              <p className="mb-3 text-sm text-muted-foreground">
                {current.movies.length < SHORTLIST_SIZE
                  ? `Only ${current.movies.length} distinct ${current.movies.length === 1 ? "film matches" : "films match"}.`
                  : "Three picks from your library"}
              </p>
              <ul className="space-y-3">
                {current.movies.map((movie) => (
                  <li key={movie.id} className="rounded-xl border border-border bg-card/80 p-4">
                    <Link href={`/library/${movie.id}`} className="text-lg font-semibold text-foreground hover:text-primary hover:underline">
                      {movie.title}{movie.year ? ` (${movie.year})` : ""}
                    </Link>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {[FORMAT_LABELS[movie.format], movie.watched ? "Watched" : "Unwatched", ...movie.genres].join(" · ")}
                    </p>
                    {movie.tags.length > 0 && <p className="mt-1 text-sm text-muted-foreground">{movie.tags.map((name) => `#${name}`).join(" · ")}</p>}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-muted-foreground">
              {activeFilters ? "No movies match these filters." : "Your library is empty."}{" "}
              <Link href="/library" className="text-primary underline">Open library</Link>
            </p>
          )
        )}
      </section>
    </div>
  );
}
