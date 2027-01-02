import Link from "next/link";
import { ThemeSelect } from "./theme-select";

export function SiteHeader({ active }: { active: "scan" | "library" | "watch" | "statistics" | "sales" }) {
  return (
    <header className="relative z-10 flex flex-col gap-3 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-8">
      <Link href="/" className="group flex flex-col leading-none">
        <span className="font-[family-name:var(--font-display)] text-2xl tracking-[0.08em] text-foreground sm:text-3xl">
          Movie Box Scanner
        </span>
        <span className="mt-1 text-xs tracking-[0.22em] text-primary uppercase">
          Home shelf archive
        </span>
      </Link>
      <div className="flex min-w-0 flex-col gap-1 sm:items-end lg:flex-row lg:items-center lg:gap-3">
        <nav className="flex flex-wrap items-center gap-1 text-sm sm:justify-end">
          <Link
            href="/"
            aria-current={active === "scan" ? "page" : undefined}
            className={`rounded-md px-3 py-2 transition-colors ${
              active === "scan"
                ? "bg-selected-surface text-foreground"
                : "text-muted-foreground hover:bg-hover-surface hover:text-foreground"
            }`}
          >
            Scan
          </Link>
          <Link
            href="/library"
            aria-current={active === "library" ? "page" : undefined}
            className={`rounded-md px-3 py-2 transition-colors ${
              active === "library"
                ? "bg-selected-surface text-foreground"
                : "text-muted-foreground hover:bg-hover-surface hover:text-foreground"
            }`}
          >
            Library
          </Link>
          <Link
            href="/sales"
            aria-current={active === "sales" ? "page" : undefined}
            className={`rounded-md px-3 py-2 transition-colors ${active === "sales" ? "bg-selected-surface text-foreground" : "text-muted-foreground hover:bg-hover-surface hover:text-foreground"}`}
          >
            Sales
          </Link>
          <Link
            href="/watch"
            aria-current={active === "watch" ? "page" : undefined}
            className={`rounded-md px-3 py-2 transition-colors ${
              active === "watch"
                ? "bg-selected-surface text-foreground"
                : "text-muted-foreground hover:bg-hover-surface hover:text-foreground"
            }`}
          >
            Watch
          </Link>
          <Link
            href="/statistics"
            aria-current={active === "statistics" ? "page" : undefined}
            className={`rounded-md px-3 py-2 transition-colors ${
              active === "statistics"
                ? "bg-selected-surface text-foreground"
                : "text-muted-foreground hover:bg-hover-surface hover:text-foreground"
            }`}
          >
            Stats
          </Link>
        </nav>
        <ThemeSelect />
      </div>
    </header>
  );
}
