import { LibraryWorkspace } from "@/components/library-workspace";
import { SiteHeader } from "@/components/site-header";

export default function LibraryPage() {
  return (
    <>
      <SiteHeader active="library" />
      <main className="relative z-10 flex-1">
        <LibraryWorkspace />
      </main>
    </>
  );
}
