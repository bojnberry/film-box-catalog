import { SiteHeader } from "@/components/site-header";
import { StatisticsWorkspace } from "@/components/statistics-workspace";

export default function StatisticsPage() {
  return (
    <>
      <SiteHeader active="statistics" />
      <main className="relative z-10 flex-1">
        <StatisticsWorkspace />
      </main>
    </>
  );
}
