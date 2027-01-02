import { SalesWorkspace } from "@/components/sales-workspace";
import { SiteHeader } from "@/components/site-header";

export default function SalesPage() {
  return (
    <>
      <SiteHeader active="sales" />
      <main><SalesWorkspace /></main>
    </>
  );
}
