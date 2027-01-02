"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatSaleAmount, parseSaleAmount } from "@/lib/disposition";
import { FORMAT_LABELS } from "@/lib/format";
import type { SalesDashboard } from "@/lib/sales";

const exportClass = "inline-flex min-h-9 items-center rounded-lg border border-input bg-card px-3 text-sm font-medium text-foreground hover:bg-hover-surface";

export function SalesWorkspace() {
  const [data, setData] = useState<SalesDashboard>();
  const [error, setError] = useState<string>();
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/sales", { signal: controller.signal, cache: "no-store" });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not load sales.");
        if (!controller.signal.aborted) {
          setData(result);
          setSelected((previous) => new Set((result as SalesDashboard).inventory.filter((item) => previous.has(item.key)).map((item) => item.key)));
        }
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load sales.");
      }
    }
    void load();
    return () => controller.abort();
  }, [revision]);

  const selection = data?.inventory.filter((item) => selected.has(item.key)) ?? [];
  const ids = selection.flatMap((item) => item.copies.map((copy) => copy.id));
  const cents = parseSaleAmount(amount);
  const allSelected = Boolean(data?.inventory.length && selection.length === data.inventory.length);

  async function mutate(url: string, options: RequestInit) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError(undefined);
    try {
      const response = await fetch(url, options);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save changes.");
      setSelected(new Set());
      setAmount("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save changes.");
    } finally {
      // Discard the stale queue while reloading (including after a conflict).
      setData(undefined);
      setRevision((previous) => previous + 1);
      busy.current = false;
      setSaving(false);
    }
  }

  function record() {
    if (!ids.length || cents === null || busy.current) return;
    if (!window.confirm(`Record ${formatSaleAmount(cents)} received for ${selection.length} physical case(s) containing ${ids.length} film entries? These copies will leave active ownership, but their full records are archived and can be restored.`)) return;
    void mutate("/api/sales", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, proceedsCents: cents }),
    });
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-5 pb-16 sm:px-8">
      <section className="space-y-4">
        <h1 className="font-[family-name:var(--font-display)] text-4xl tracking-[0.06em] text-foreground sm:text-5xl">Sales</h1>
        <p className="text-muted-foreground">Sort your physical collection, export the selling list, and record cash actually received.</p>
        {error && <p role="alert" className="rounded-lg border border-danger-border bg-danger-surface p-3 text-destructive">{error}</p>}
        {data ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="col-span-2 rounded-2xl border border-border bg-card p-4 sm:col-span-1">
              <p className="text-xs text-muted-foreground">Mac Studio fund · CAD received</p>
              <p className="mt-2 break-words text-2xl font-semibold text-success">{formatSaleAmount(data.totalCents)}</p>
              <p className="text-xs text-muted-foreground">{data.soldCaseCount} cases sold</p>
            </div>
            {(["sell", "keep", "undecided"] as const).map((status) => (
              <Link key={status} href={`/library?disposition=${status}`} className="rounded-2xl border border-border bg-card p-4 hover:bg-hover-surface">
                <p className="text-sm text-muted-foreground">{status === "sell" ? "For sale" : status === "keep" ? "Keep" : "Undecided"}</p>
                <p className="mt-2 text-2xl font-semibold text-foreground">{data.counts[status]}</p>
                <p className="text-xs text-muted-foreground">Physical cases</p>
              </Link>
            ))}
          </div>
        ) : <p role="status" className="text-sm text-muted-foreground">{error ? "Could not load current data." : "Loading sales…"}</p>}
        <div className="flex flex-wrap gap-2">
          <a className={exportClass} href="/api/sales/export" download>Export selling list CSV</a>
          <a className={exportClass} href="/api/sales/export?kind=history" download>Export sales history CSV</a>
        </div>
      </section>

      {data && <>
        <section className="space-y-4">
          <h2 className="text-xl font-semibold">For sale</h2>
          {!data.inventory.length ? <p className="rounded-xl border border-dashed border-border p-5 text-muted-foreground">Mark copies as Sell in the <Link href="/library" className="text-primary underline">library</Link> first.</p> : <>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={allSelected} disabled={saving}
                  className="size-4 accent-primary"
                  onChange={(event) => setSelected(new Set(event.target.checked ? data.inventory.map((item) => item.key) : []))} />
                Select all cases
              </label>
              <span aria-live="polite">{selection.length} cases selected · {ids.length} film entries</span>
            </div>
            <form className="space-y-2 rounded-xl border border-border bg-card p-4" onSubmit={(event) => { event.preventDefault(); record(); }}>
              <label htmlFor="sale-amount" className="text-sm font-medium">Amount actually received (CAD) for selected cases</label>
              <div className="flex flex-wrap items-center gap-2">
                <Input id="sale-amount" value={amount} inputMode="decimal" placeholder="e.g. 25.00" disabled={saving}
                  onChange={(event) => setAmount(event.target.value)} className="max-w-48" />
                <Button type="submit" disabled={saving || !ids.length || cents === null}>Record sale</Button>
              </div>
              <p className="text-xs text-muted-foreground">Select one case or a whole lot. Enter the total received once; a multi-film case counts as one item.</p>
            </form>
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card/70">
              {data.inventory.map((item) => (
                <li key={item.key} className="flex items-start gap-3 p-4">
                  <input type="checkbox" aria-label={`Select ${item.copies.map((copy) => copy.title).join(", ")}`}
                    className="mt-1 size-4 shrink-0 accent-primary" checked={selected.has(item.key)} disabled={saving}
                    onChange={(event) => setSelected((previous) => {
                      const next = new Set(previous);
                      if (event.target.checked) next.add(item.key); else next.delete(item.key);
                      return next;
                    })} />
                  <div className="min-w-0 space-y-1">
                    {item.copies.map((copy) => <Link key={copy.id} href={`/library/${copy.id}`} className="block break-words text-foreground hover:text-primary hover:underline">
                      {copy.title}{copy.year && ` (${copy.year})`}
                    </Link>)}
                    <p className="text-xs text-muted-foreground">{[FORMAT_LABELS[item.format], item.editionName, item.distributor, item.catalogueNumber, item.barcode, item.region && `Region ${item.region}`].filter(Boolean).join(" · ")}{item.copies.length > 1 && " · Multi-film case"}</p>
                  </div>
                </li>
              ))}
            </ul>
          </>}
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-semibold">Recorded sales</h2>
          {!data.history.length ? <p className="text-muted-foreground">No completed sales yet.</p> :
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card/70">
              {data.history.map((sale) => (
                <li key={sale.id} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-words font-medium">{sale.titles}</p>
                      <p className="text-xs text-muted-foreground">{new Date(sale.soldAt).toLocaleDateString("en-CA")} · {sale.caseCount} cases · {sale.filmCount} film entries</p>
                    </div>
                    <p className="shrink-0 font-semibold text-success">{formatSaleAmount(sale.proceedsCents)}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <a className={exportClass} href={`/api/sales/${sale.id}`} download>Download copy archive</a>
                    <Button variant="ghost" disabled={saving} onClick={() => {
                      if (window.confirm("Undo this sale? Its copies will return to the selling list and its amount will be deducted from sales proceeds.")) {
                        void mutate(`/api/sales/${sale.id}`, { method: "DELETE" });
                      }
                    }}>Undo sale</Button>
                  </div>
                </li>
              ))}
            </ul>}
        </section>
      </>}
    </div>
  );
}
