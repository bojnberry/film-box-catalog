"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { FORMAT_LABELS, MEDIA_FORMATS } from "@/lib/format";
import type { Statistics } from "@/lib/statistics";

function Ranking({ title, rows, coverage }: {
  title: string;
  rows: Statistics["genres"];
  coverage?: number;
}) {
  return (
    <section className="min-w-0 rounded-xl border border-border bg-card p-4">
      <h2 className="font-[family-name:var(--font-display)] text-3xl tracking-wide">Top 10 {title}</h2>
      {coverage !== undefined && (
        <p className="text-sm text-muted-foreground">Based on {coverage} {coverage === 1 ? "film" : "films"} with credits</p>
      )}
      {!rows.length && <p className="mt-4 text-muted-foreground">No {title} recorded yet.</p>}
      <ol className="mt-3 divide-y divide-border">
        {rows.map(({ name, count }, index) => (
          <li key={name} className="flex items-center gap-3 py-2 tabular-nums">
            <span className="w-5 text-right text-sm text-muted-foreground">{index + 1}</span>
            <span className="flex-1 wrap-anywhere">{name}</span>
            <span className="font-semibold text-primary">{count}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function StatisticsWorkspace() {
  const [stats, setStats] = useState<Statistics>();
  const [updating, setUpdating] = useState(false);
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
    async function update() {
      try {
        let after = "";
        while (!signal.aborted) {
          const response = await fetch("/api/statistics", {
            method: "POST", signal, headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ after }),
          });
          if (!response.ok) throw new Error();
          const { stats, next } = await response.json();
          if (signal.aborted) return;
          setStats(stats);
          if (!stats.missing) break;
          if (!next) throw new Error();
          after = next;
        }
      } catch {
        if (!signal.aborted) setError("OMDb could not load all credits. Saved credits are available. Try again later.");
      } finally {
        if (!signal.aborted) setUpdating(false);
      }
    }
    void update();
    return () => controller.abort();
  }, [updating]);

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-5 pb-16 sm:px-8">
      <h1 className="font-[family-name:var(--font-display)] text-4xl tracking-[0.06em] sm:text-5xl">Library statistics</h1>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {!stats && (error ? (
        <Button onClick={() => { setError(""); setRetry((n) => n + 1); }}>Retry</Button>
      ) : <p role="status">Loading statistics…</p>)}
      {stats && (
        <>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {[
              ["Distinct films", stats.films],
              ["Total copies", stats.copies],
              ...MEDIA_FORMATS.map((format) => [FORMAT_LABELS[format], stats.formats[format]]),
            ].map(([label, count]) => (
              <div key={label} className="rounded-xl border border-border bg-card p-4">
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="text-3xl font-semibold tabular-nums text-primary">{count.toLocaleString()}</dd>
              </div>
            ))}
          </dl>
          {stats.copies === 0 ? (
            <p>Your library is empty. <Link className="text-primary underline" href="/">Scan a shelf</Link></p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                Formats count every copy. Each film counts once per genre, actor or director.
                Copies match by IMDb ID or, when unlinked, by title and year. Unlinked copies without a year count separately.
              </p>
              <div className="grid gap-4 lg:grid-cols-3">
                <Ranking title="genres" rows={stats.genres} />
                <Ranking title="actors" rows={stats.actors} coverage={stats.withActors} />
                <Ranking title="directors" rows={stats.directors} coverage={stats.withDirectors} />
              </div>
              <section className="space-y-2 rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
                <p>Actor and director counts use the names listed by OMDb for films linked to IMDb.</p>
                <p role="status">
                  {stats.missing
                    ? `${updating ? "Loading credits… " : ""}${stats.missing} IMDb-linked ${stats.missing === 1 ? "film needs" : "films need"} a lookup. Each lookup uses one OMDb request.`
                    : "All IMDb-linked films are up to date."}
                </p>
                {stats.missing > 0 && (stats.configured ? (
                  <Button size="lg" onClick={() => { setError(""); setUpdating(!updating); }}>
                    {updating ? "Pause" : "Load missing credits"}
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
