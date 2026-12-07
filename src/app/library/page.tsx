import { Suspense } from "react";
import { LibraryWorkspace } from "@/components/library-workspace";
import { SiteHeader } from "@/components/site-header";

export default function LibraryPage() {
  return (
    <>
      <SiteHeader active="library" />
      <main className="relative z-10 flex-1">
        <Suspense fallback={<p className="px-5 py-10 text-muted-foreground sm:px-8">Loading library…</p>}>
          <LibraryWorkspace />
        </Suspense>
      </main>
    </>
  );
}
