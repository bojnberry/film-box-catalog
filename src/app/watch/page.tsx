import { SiteHeader } from "@/components/site-header";
import { WatchWorkspace } from "@/components/watch-workspace";

export default function WatchPage() {
  return (
    <>
      <SiteHeader active="watch" />
      <main className="relative z-10 flex-1">
        <WatchWorkspace />
      </main>
    </>
  );
}
