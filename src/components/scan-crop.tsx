"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

const full = { left: 0, top: 0, right: 100, bottom: 100 };
type Rect = typeof full;
type Edge = keyof Rect;
const edges: Edge[] = ["left", "top", "right", "bottom"];

function adjust(r: Rect, edge: Edge, value: number) {
  const min = edge === "right" ? r.left + 5 : edge === "bottom" ? r.top + 5 : 0;
  const max = edge === "left" ? r.right - 5 : edge === "top" ? r.bottom - 5 : 100;
  return { ...r, [edge]: Math.max(min, Math.min(max, value)) };
}

async function cropPhoto(image: HTMLImageElement, r: Rect) {
  const x = (percent: number) => Math.round(percent * image.naturalWidth / 100);
  const y = (percent: number) => Math.round(percent * image.naturalHeight / 100);
  const canvas = document.createElement("canvas");
  const left = x(r.left);
  const top = y(r.top);
  canvas.width = x(r.right) - left;
  canvas.height = y(r.bottom) - top;
  const ctx = canvas.getContext("2d");
  if (!ctx || !canvas.width || !canvas.height) throw new Error("Cannot crop this image.");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, -left, -top);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.95));
  if (!blob || blob.size > 12 * 1024 * 1024) {
    throw new Error("Could not prepare a JPEG under 12 MB. Try a smaller crop.");
  }
  return new File([blob], "shelf-crop.jpg", { type: blob.type });
}

export function ScanCrop({ file, onScan, onCancel }: {
  file: File;
  onScan: (photo: File) => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const [rect, setRect] = useState(full);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const changed = edges.some(edge => rect[edge] !== full[edge]);

  useEffect(() => {
    const modal = dialog.current!;
    const url = URL.createObjectURL(file);
    image.current!.src = url;
    modal.showModal();
    return () => {
      modal.close();
      URL.revokeObjectURL(url);
    };
  }, [file]);

  async function submit() {
    setBusy(true);
    try {
      onScan(await cropPhoto(image.current!, rect));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not crop photo.");
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="crop-heading"
      onCancel={event => { event.preventDefault(); if (!busy) onCancel(); }}
      className="m-auto w-[min(94vw,52rem)] rounded-2xl border border-border bg-card p-5 text-foreground backdrop:bg-black/75">
      <h2 id="crop-heading" className="text-xl font-semibold">Frame your shelf</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Drag the four handles or use the arrow keys to trim the edges. Your original stays untouched.
      </p>
      <div className="relative mx-auto my-6 w-fit max-w-full select-none">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img ref={image} alt="Shelf to scan" draggable={false}
          className="block h-auto max-h-[55dvh] w-auto max-w-full"
          onLoad={() => setReady(true)} onError={() => setError("Unable to preview this photo.")} />
        {ready && (
          <>
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              <div className="absolute border-2 border-white shadow-[0_0_0_100vmax_rgba(0,0,0,0.6)]"
                style={{ left: rect.left + "%", right: 100 - rect.right + "%",
                  top: rect.top + "%", bottom: 100 - rect.bottom + "%" }} />
            </div>
            {edges.map(edge => {
              const horizontal = edge === "left" || edge === "right";
              return (
                <button key={edge} type="button" disabled={busy}
                  aria-label={"Adjust " + edge + " edge, " + Math.round(rect[edge]) + "%"}
                  className="absolute grid size-10 -translate-x-1/2 -translate-y-1/2 touch-none place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-white"
                  style={{
                    left: (horizontal ? rect[edge] : (rect.left + rect.right) / 2) + "%",
                    top: (horizontal ? (rect.top + rect.bottom) / 2 : rect[edge]) + "%",
                    cursor: horizontal ? "ew-resize" : "ns-resize",
                  }}
                  onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
                  onPointerMove={e => {
                    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                    const bounds = image.current!.getBoundingClientRect();
                    const position = horizontal ? (e.clientX - bounds.left) / bounds.width
                      : (e.clientY - bounds.top) / bounds.height;
                    setRect(previous => adjust(previous, edge, position * 100));
                  }}
                  onKeyDown={e => {
                    const step = e.key === (horizontal ? "ArrowLeft" : "ArrowUp") ? -1
                      : e.key === (horizontal ? "ArrowRight" : "ArrowDown") ? 1 : 0;
                    if (!step) return;
                    e.preventDefault();
                    setRect(previous => adjust(previous, edge, previous[edge] + step));
                  }}>
                  <span className="rounded-full border border-black bg-white px-1.5 font-bold text-black shadow">
                    {horizontal ? "↔" : "↕"}
                  </span>
                </button>
              );
            })}
          </>
        )}
      </div>
      {error && <p role="alert" className="mb-3 text-sm">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" disabled={busy} onClick={onCancel}>Cancel</Button>
        {changed && <Button variant="outline" disabled={busy}
          onClick={() => { setRect(full); setError(""); }}>Reset</Button>}
        <Button variant={changed ? "outline" : "default"} disabled={busy}
          onClick={() => onScan(file)}>Scan full photo</Button>
        {changed && <Button disabled={busy} onClick={submit}>
          {busy ? "Preparing…" : "Scan crop"}
        </Button>}
      </div>
    </dialog>
  );
}
