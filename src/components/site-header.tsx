import Link from "next/link";

export function SiteHeader({ active }: { active: "scan" | "library" }) {
  return (
    <header className="relative z-10 flex items-center justify-between gap-4 px-5 py-5 sm:px-8">
      <Link href="/" className="group flex flex-col leading-none">
        <span className="font-[family-name:var(--font-display)] text-2xl tracking-[0.08em] text-[var(--film-cream)] sm:text-3xl">
          Movie Box Scanner
        </span>
        <span className="mt-1 text-xs tracking-[0.22em] text-[var(--film-amber)]/80 uppercase">
          Home shelf archive
        </span>
      </Link>
      <nav className="flex items-center gap-1 text-sm">
        <Link
          href="/"
          className={`rounded-md px-3 py-2 transition-colors ${
            active === "scan"
              ? "bg-[var(--film-amber)]/15 text-[var(--film-cream)]"
              : "text-[var(--film-muted)] hover:text-[var(--film-cream)]"
          }`}
        >
          Scan
        </Link>
        <Link
          href="/library"
          className={`rounded-md px-3 py-2 transition-colors ${
            active === "library"
              ? "bg-[var(--film-amber)]/15 text-[var(--film-cream)]"
              : "text-[var(--film-muted)] hover:text-[var(--film-cream)]"
          }`}
        >
          Library
        </Link>
      </nav>
    </header>
  );
}
