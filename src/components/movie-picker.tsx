"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";

type Match = { id: string; title: string; year: string; director: string; poster: string | null };

export function MoviePicker({ title, label, existing, disabled, onPick }: {
  title: string;
  label?: string;
  existing?: boolean;
  disabled: boolean;
  onPick: (id: string | null, label: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const active = useRef<AbortController | null>(null);
  const [year, setYear] = useState("");
  const [manual, setManual] = useState("");
  const manualId = manual.trim().match(/^(?:https?:\/\/(?:(?:www|m)\.)?imdb\.com\/title\/)?(tt\d+)(?:[/?#].*)?$/i)?.[1].toLowerCase();
  const [matches, setMatches] = useState<Match[]>([]);
  const [status, setStatus] = useState("");

  async function search(filter: string) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setMatches([]);
    setStatus("Finding films…");
    try {
      const query = new URLSearchParams({ title, year: filter });
      const response = await fetch("/api/movie-matches?" + query, { signal: controller.signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (controller.signal.aborted) return;
      setMatches(data.matches);
      setStatus(data.matches.length ? "" : "No results. Try another year or enter an IMDb ID.");
    } catch (err) {
      if (!controller.signal.aborted) setStatus(err instanceof Error ? err.message : "Search failed.");
    }
  }

  function choose(id: string | null, description: string) {
    dialog.current?.close();
    onPick(id, description);
  }

  return (
    <div className="space-y-1">
      {label && <p className="text-sm text-primary">{label}</p>}
      <Button type="button" variant="outline" disabled={disabled || !title.trim()} onClick={() => {
        dialog.current?.showModal();
        setYear("");
        setManual("");
        void search("");
      }}>{existing ? "Wrong movie?" : label ? "Change match" : "Choose IMDb match"}</Button>
      <dialog ref={dialog} onClose={() => active.current?.abort()} aria-label="Choose IMDb match"
        className="m-auto max-h-[88dvh] w-[94vw] max-w-lg space-y-3 overflow-y-auto rounded-xl border border-border bg-card p-4 text-foreground backdrop:bg-scrim/70">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xl font-semibold">Which {title}?</h2>
          <Button type="button" variant="outline" onClick={() => dialog.current?.close()}>Cancel</Button>
        </div>
        {existing && <p className="text-sm">Choosing a film replaces the year, genres and cast association for this copy only.</p>}
        <div className="flex gap-2">
          <input aria-label="Release year" className="min-w-0 flex-1 rounded border border-border bg-background p-2"
            inputMode="numeric" placeholder="Release year" maxLength={4} value={year} onChange={e => setYear(e.target.value)} />
          <Button type="button" onClick={() => void search(year)}>Search</Button>
        </div>
        <a href={"https://www.imdb.com/find/?s=tt&q=" + encodeURIComponent(title + (year ? " " + year : ""))}
          target="_blank" rel="noreferrer" className="block text-sm text-primary underline">Search IMDb in a new tab</a>
        <p role="status" className="text-sm">{status}</p>
        {matches.map(match => (
          <div key={match.id} className="flex items-center gap-2 border-b border-border py-2">
            <button type="button" className="flex flex-1 items-center gap-3 text-left hover:underline"
              onClick={() => choose(match.id, match.title + " (" + match.year + ") · " + match.id)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {match.poster && <img src={match.poster} width="52" alt="" referrerPolicy="no-referrer" />}
              <span>{match.title} ({match.year})<br /><span className="text-sm text-muted-foreground">{match.director}</span></span>
            </button>
            <a className="text-primary underline" href={`https://www.imdb.com/title/${match.id}/`} target="_blank" rel="noreferrer">IMDb</a>
          </div>
        ))}
        <div className="flex gap-2">
          <input className="min-w-0 flex-1 rounded border border-border bg-background p-2"
            aria-label="IMDb ID" placeholder="IMDb link or tt number" value={manual} onChange={e => setManual(e.target.value)} />
          <Button type="button" disabled={!manualId}
            onClick={() => manualId && choose(manualId, manualId)}>Use ID</Button>
        </div>
        {!existing && <Button type="button" variant="outline" onClick={() => choose(null, "No IMDb match")}>Leave unmatched</Button>}
      </dialog>
    </div>
  );
}
