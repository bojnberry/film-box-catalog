import { LibraryWorkspace } from "@/components/library-workspace";
import { SiteHeader } from "@/components/site-header";

export default async function LibraryPage({ searchParams }: PageProps<"/library">) {
  const { tag } = await searchParams;
  const initialTag = typeof tag === "string" ? tag.trim() : "";
  return (
    <>
      <SiteHeader active="library" />
      <main className="relative z-10 flex-1">
        <LibraryWorkspace key={initialTag} initialTag={initialTag} />
      </main>
    </>
  );
}
