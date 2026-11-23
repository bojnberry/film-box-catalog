import { ScanWorkspace } from "@/components/scan-workspace";
import { SiteHeader } from "@/components/site-header";

export default function HomePage() {
  return (
    <>
      <SiteHeader active="scan" />
      <main className="relative z-10 flex-1">
        <ScanWorkspace />
      </main>
    </>
  );
}
