"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FORMAT_LABELS, MEDIA_FORMATS } from "@/lib/format";
import type { Statistics } from "@/lib/statistics";

type Selection = { name: string; keys?: string[]; format?: typeof MEDIA_FORMATS[number]; copies?: boolean };

function FilmList({ stats, selection, close }: {
  stats: Statistics;
  selection: Selection;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const keys = selection.keys && new Set(selection.keys);
  const seen = new Set<string>();
  const caseTitles = new Map<string, string[]>();
  if (selection.copies) for (const row of stats.catalogue) {
    const titles = caseTitles.get(row.caseKey) ?? [];
    titles.push(row.title);
    caseTitles.set(row.caseKey, titles);
  }
  const rows = stats.catalogue.filter(row => {
    if (selection.format && selection.format !== row.format) return false;
    if (keys && !keys.has(row.key)) return false;
    const key = selection.copies ? row.caseKey : row.key;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => a.title.localeCompare(b.title, "en") ||
    String(a.year ?? "").localeCompare(String(b.year ?? "")) || a.id - b.id);

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog ref={ref} aria-labelledby="stat-heading" onCancel={close}
      className="m-auto max-h-[85dvh] w-[92vw] max-w-lg overflow-y-auto rounded-xl border border-border bg-card text-foreground backdrop:bg-scrim/70">
      <div className="sticky top-0 flex items-center justify-between gap-3 border-b border-border bg-card p-4">
        <h2 id="stat-heading" className="text-lg font-semibold">{selection.name} ({rows.length})</h2>
        <Button variant="outline" onClick={close}>Close</Button>
      </div>
      <ul className="divide-y divide-border px-4">
        {rows.map(row => (
          <li key={row.id}>
            <Link href={`/library/${row.id}`} prefetch={false}
              className="flex min-h-12 items-center justify-between gap-3 py-2 hover:underline">
              <span className="wrap-anywhere">{selection.copies && (caseTitles.get(row.caseKey)?.length ?? 0) > 1
                ? caseTitles.get(row.caseKey)?.join(" · ")
                : row.title + (row.year ? ` (${row.year})` : "")}</span>
              <span className="shrink-0 text-sm text-primary">{FORMAT_LABELS[row.format]} ›</span>
            </Link>
          </li>
        ))}
      </ul>
    </dialog>
  );
}

function Ranking({ title, rows, coverage, select }: {
  select: (selection: Selection) => void;
  title: string;
  rows: Statistics["genres"];
  coverage?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const [limit, setLimit] = useState(100);
  const [query, setQuery] = useState("");
  const matches = expanded ? rows.filter(row => row.name.toLowerCase().includes(query.trim().toLowerCase())) : rows.slice(0, 10);
  return (
    <section className="min-w-0 rounded-xl border border-border bg-card p-4">
      <h2 className="font-[family-name:var(--font-display)] text-3xl tracking-wide">{expanded ? "All" : "Top 10"} {title}</h2>
      {coverage !== undefined && (
        <p className="text-sm text-muted-foreground">Based on {coverage} {coverage === 1 ? "film" : "films"} with credits</p>
      )}
      {!rows.length && <p className="mt-4 text-muted-foreground">No {title} recorded yet.</p>}
      {rows.length > 10 && (
        <div className="mt-2 space-y-2">
          <Button variant="outline" aria-expanded={expanded} onClick={() => { setLimit(100); setExpanded(!expanded); setQuery(""); }}>
            {expanded ? "Show top 10" : `View all (${rows.length})`}
          </Button>
          {expanded && <input type="search" aria-label={`Search ${title}`} placeholder={`Search ${title}`}
            className="block w-full rounded border border-border bg-background p-2"
            value={query} onChange={event => { setLimit(100); setQuery(event.target.value); }} />}
          {expanded && !matches.length && <p>No matches</p>}
        </div>
      )}
      <ol className="mt-3 divide-y divide-border">
        {matches.slice(0, limit).map(({ name, count, keys }, index) => (
          <li key={name}>
            <button type="button" onClick={() => select({ name, keys })}
              className="flex min-h-12 w-full items-center gap-3 py-2 text-left tabular-nums hover:bg-hover-surface">
            <span className="w-5 text-right text-sm text-muted-foreground">{expanded && query.trim() ? null : index + 1}</span>
            <span className="flex-1 wrap-anywhere">{name}</span>
            <span className="font-semibold text-primary">{count} ›</span>
            </button>
          </li>
        ))}
      </ol>
      {matches.length > limit && <Button variant="outline" onClick={() => setLimit(limit + 100)}>
        Show more ({matches.length - limit} remaining)
      </Button>}
    </section>
  );
}

export function StatisticsWorkspace() {
  const [selection, select] = useState<Selection | null>(null);
  const [stats, setStats] = useState<Statistics>();
  const [updating, setUpdating] = useState<"omdb" | "tmdb" | null>(null);
  const [processed, setProcessed] = useState(0);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const response = await fetch("/api/statistics", { signal });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!signal.aborted) setStats(data);
      } catch {
        if (!signal.aborted) setError("Could not load library statistics.");
      }
    }
    void load();
    return () => controller.abort();
  }, [retry]);

  useEffect(() => {
    if (!updating) return;
    const controller = new AbortController();
    const { signal } = controller;
    const provider = updating;
    async function update() {
      try {
        let after = "";
        while (!signal.aborted) {
          const response = await fetch("/api/statistics", {
            method: "POST", signal, headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ after, provider }),
          });
          if (!response.ok) throw new Error();
          const { stats, next } = await response.json();
          if (signal.aborted) return;
          if (stats) setStats(stats);
          if (next) setProcessed(n => n + 4);
          if (!next) break;
          after = next;
        }
      } catch {
        if (!signal.aborted) setError(`${provider === "tmdb" ? "TMDB" : "OMDb"} lookup stopped. Check your key or try again later. Saved credits are available.`);
      } finally {
        if (!signal.aborted) setUpdating(null);
      }
    }
    void update();
    return () => controller.abort();
  }, [updating]);

  function toggle(provider: "omdb" | "tmdb") {
    setError("");
    setProcessed(0);
    setUpdating(updating ? null : provider);
    if (updating) setRetry(n => n + 1);
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-5 pb-16 sm:px-8">
      <h1 className="font-[family-name:var(--font-display)] text-4xl tracking-[0.06em] sm:text-5xl">Library statistics</h1>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {!stats && (error ? (
        <Button onClick={() => { setError(""); setRetry((n) => n + 1); }}>Retry</Button>
      ) : <p role="status">Loading statistics…</p>)}
      {stats && (
        <>
          {selection && <FilmList stats={stats} selection={selection} close={() => select(null)} />}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { name: "Distinct films", count: stats.films },
              { name: "Total copies", count: stats.copies, copies: true },
              ...MEDIA_FORMATS.map(format => ({
                name: FORMAT_LABELS[format], count: stats.formats[format], format, copies: true,
              })),
            ].map(item => (
              <button type="button" key={item.name} disabled={!item.count} onClick={() => select(item)}
                className="rounded-xl border border-border bg-card p-4 text-left enabled:hover:bg-hover-surface">
                <span className="block text-sm text-muted-foreground">{item.name}</span>
                <span className="text-3xl font-semibold tabular-nums text-primary">{item.count.toLocaleString()}</span>
              </button>
            ))}
          </div>
          {stats.copies === 0 ? (
            <p>Your library is empty. <Link className="text-primary underline" href="/">Scan a shelf</Link></p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                Select a total or a ranked name to see its titles. Formats count physical cases. A multi-film case counts once. Each film counts once per genre, actor or director.
                Copies match by IMDb ID or, when unlinked, by title and year. Unlinked copies without a year count separately.
              </p>
              <section className="space-y-2 rounded-xl border border-border bg-card p-4 text-sm">
                <h2 className="font-semibold">Cast credits</h2>
                <p>Cast includes everyone listed by OMDb or TMDB. Actors and actresses use TMDB’s gender categories. Other and unspecified credits stay in Cast.</p>
                {stats.tmdbConfigured ? (
                  <>
                    <p>{stats.castMissing} IMDb-linked titles without TMDB cast data. Loading sends their IMDb IDs to TMDB.</p>
                    {stats.castMissing > 0 && <Button disabled={updating === "omdb"} onClick={() => toggle("tmdb")}>
                      {updating === "tmdb" ? "Pause" : "Load TMDB cast"}
                    </Button>}
                  </>
                ) : <p>Set TMDB_READ_TOKEN in .env.local and restart to load actor and actress rankings.</p>}
                {updating && <p role="status">Loading {updating.toUpperCase()} credits… {processed} titles checked</p>}
              </section>
              <div className="grid gap-4 lg:grid-cols-2 items-start">
                <Ranking select={select} title="genres" rows={stats.genres} />
                <Ranking select={select} title="cast" rows={stats.allCast} coverage={stats.withActors} />
                <Ranking select={select} title="actors" rows={stats.actors} coverage={stats.withCast} />
                <Ranking select={select} title="actresses" rows={stats.actresses} coverage={stats.withCast} />
                <Ranking select={select} title="directors" rows={stats.directors} coverage={stats.withDirectors} />
              </div>
              <section className="space-y-2 rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
                <p>Director and principal cast credits come from OMDb.
                {stats.withCast > 0 && <span className="mt-2 block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img width="64" alt="TMDB" referrerPolicy="no-referrer" src="https://commons.wikimedia.org/wiki/Special:FilePath/Tmdb.new.logo.svg" />
                  This product uses the TMDB API but is not endorsed or certified by TMDB.
                </span>}</p>
                <p role="status">
                  {stats.missing
                    ? `${stats.missing} IMDb-linked ${stats.missing === 1 ? "film needs" : "films need"} a lookup. Each lookup uses one OMDb request.`
                    : "All IMDb-linked films are up to date."}
                </p>
                {stats.missing > 0 && (stats.configured ? (
                  <Button size="lg" disabled={updating === "tmdb"} onClick={() => toggle("omdb")}>
                    {updating === "omdb" ? "Pause" : "Load missing credits"}
                  </Button>
                ) : <p>Set OMDB_API_KEY on the server to load missing credits.</p>)}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
