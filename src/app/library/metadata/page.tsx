"use client";

import Link from "next/link";
import { useEffect, useState, useRef, useCallback } from "react";
import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import { MoviePicker } from "@/components/movie-picker";
import { physicalTitle } from "@/lib/normalize";

type Flag = { id: number; title: string; format: string; year: string | null; kind: string; reason: string; link: string;
  choices: { id: string; year: string; type: string }[] };
type Status = { enabled: number; configured: boolean; audit: number; pending: number; daily: number;
  used: number; flags: Flag[]; message: string; next_at: number };

export default function MetadataPage() {
  const [data,setData] = useState<Status>();
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [filter,setFilter] = useState("");
  const generation = useRef(0);
  const request = useCallback(async (action?: string, item?: Flag, replacement?: string | null) => {
    const seq = ++generation.current;
    if (action) { setBusy(true); setError(""); }
    try {
      const response = await fetch("/api/metadata", action ? {
        method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({action,item,replacement}),
      } : {cache:"no-store"});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not load the queue.");
      if (seq === generation.current) setData(result);
    } catch (err) {
      if (seq === generation.current) setError(err instanceof Error ? err.message : "Connection failed.");
    } finally { if (action) setBusy(false); }
  }, []);
  useEffect(() => {
    if (busy) return;
    const refresh = () => { if (!document.hidden) void request(); };
    const timer = setTimeout(refresh,0);
    const poll = setInterval(refresh,20000);
    return () => { clearTimeout(timer); clearInterval(poll); };
  }, [request,busy]);
  function choose(row: Flag,id: string | null,label: string) {
    if (!id || window.confirm("Use " + label + " for copy #" + row.id + " of " + row.title +
      "? This replaces its IMDb link, year, genres and credit association.")) void request("decide",row,id);
  }
  return <>
    <SiteHeader active="library" />
    <main className="relative z-10 mx-auto w-full max-w-3xl space-y-5 px-5 py-8">
      <Link href="/library" className="text-primary underline">Back to library</Link>
      <h1 className="text-3xl font-bold">OMDb queue &amp; version review</h1>
      <p>Fill missing years, genres and credits for linked copies. Unlinked titles come here for your approval.
        Audit scans also checks existing scan links for other versions. Only you can change a link.</p>
      {error && <p role="alert" className="text-warning">{error}</p>}
      {!data && !error && <p>Loading queue…</p>}
      {data && <>
        <section className="space-y-3 rounded-xl border border-border bg-card p-4">
          <p role="status">{!data.configured ? "OMDb key missing" : !data.enabled ? "Paused" :
            data.used >= data.daily ? "Waiting for midnight UTC" : data.message ? "Waiting to retry" :
            data.pending ? "Running" : "Up to date"} · {data.pending} pending · {data.flags.length} for review</p>
          <p className="text-sm">{data.used} of {data.daily} background jobs today (UTC). Other OMDb requests count separately.
            Runs while the server is on. Scan audit {data.audit ? "enabled" : "off"}.</p>
          {data.message && <p>{data.message} Retry after {new Date(data.next_at).toLocaleString()}.</p>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy || !data.configured && !data.enabled} onClick={() => void request(data.enabled ? "pause" : "start")}>
              {data.enabled ? "Pause queue" : "Start queue"}</Button>
            {!data.audit && <Button variant="outline" disabled={busy || !data.configured}
              onClick={() => void request("audit")}>Start queue + audit scans</Button>}
            <Button variant="outline" disabled={busy} onClick={() => { setError(""); void request(); }}>Refresh</Button>
          </div>
        </section>
        <h2 className="text-xl font-semibold">Check these copies</h2>
        <p>Suggestions use exact titles from the first page of OMDb results. A flag is a reason to check the case, not proof of a mistake.</p>
        <input className="w-full rounded border border-border bg-card p-3" aria-label="Filter by title" placeholder="Filter by title" value={filter} onChange={e=>setFilter(e.target.value)} />
        {data.flags.filter(row=>row.title.toLowerCase().includes(filter.toLowerCase())).map(row =>
          <article key={row.id + row.kind + row.link} className="space-y-3 rounded-xl border border-border bg-card p-4">
            <Link className="font-semibold underline" href={"/library/"+row.id}>{row.title} · {row.format.toUpperCase()} · #{row.id}</Link>
            <p className="text-warning">{row.reason}</p>
            {row.link && <a className="block underline" target="_blank" rel="noreferrer" href={"https://www.imdb.com/title/"+row.link+"/"}>Current · {row.year} {row.link}</a>}
            {row.choices.filter(c=>c.id!==row.link).map(c=><div key={c.id} className="flex flex-wrap items-center justify-between gap-2">
              <a className="underline" target="_blank" rel="noreferrer" href={"https://www.imdb.com/title/"+c.id+"/"}>{c.year} · {c.type} · {c.id}</a>
              <Button disabled={busy} variant="outline" onClick={()=>choose(row,c.id,c.year+" "+c.id)}>Use this version</Button>
            </div>)}
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy} onClick={()=>choose(row,null,"")}>{row.link ? "Keep current" : "Leave unlinked"}</Button>
              <MoviePicker title={physicalTitle(row.title).base} existing disabled={busy} onPick={(id,label)=>choose(row,id,label)} />
            </div>
          </article>)}
      </>}
    </main>
  </>;
}
