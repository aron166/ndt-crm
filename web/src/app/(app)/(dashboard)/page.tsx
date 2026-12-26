import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { currentTenantId } from "@/lib/access/current";
import { getActor } from "@/lib/actor";
import { Dashboard } from "../_today/Dashboard";
import { loadDashboard } from "../_today/load";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const tenantId = await currentTenantId();
  const [{ userId }, { all, checks, who }] = await Promise.all([getActor(tenantId), searchParams]);
  return (
    <>
      <RefreshOnFocus />
      <Dashboard d={await loadDashboard(tenantId, userId, new Date(), checks === "all", who === "all" || who === "mine" ? who : undefined)} all={all} />
    </>
  );
}
