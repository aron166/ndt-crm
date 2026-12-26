import { redirect } from "next/navigation";
import { listAppApiKeys, listAppKeyAudit } from "@/app/actions/app-keys";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import f from "@/components/frame/form.module.css";
import { currentTenantId } from "@/lib/access/current";
import { getActor, requirePermission } from "@/lib/actor";
import { db } from "@/lib/db";
import { GCAL_SCOPE, gcalRedirectUri, isCalendarConnected } from "@/lib/integrations/google-calendar";
import { ApiKeys } from "./ApiKeys";
import { Integrations } from "./Integrations";

type Search = Promise<{ gcal?: string; tab?: string }>;
const TITLE = { integrations: "Integrations", apikeys: "API keys" };
/** The two settings that are filters of one address; without one, Settings opens on the rules. Google sends the person back here with its answer, which stands on the integrations. */
const tabOf = ({ gcal, tab }: { gcal?: string; tab?: string }) => (tab === "integrations" || tab === "apikeys" ? tab : gcal ? "integrations" : null);

export const generateMetadata = async ({ searchParams }: { searchParams: Search }) => {
  const tab = tabOf(await searchParams);
  return { title: tab ? TITLE[tab] : "Settings" };
};

export default async function SettingsPage({ searchParams }: { searchParams: Search }) {
  const search = await searchParams;
  const tab = tabOf(search);
  if (!tab) redirect("/settings/sales");
  const tenantId = await currentTenantId();
  return (
    <>
      <PageHeader at={`/settings?tab=${tab}`} />
      <Sheet narrow>{tab === "apikeys" ? <Keys tenantId={tenantId} /> : <Connections tenantId={tenantId} result={search.gcal ?? null} />}</Sheet>
    </>
  );
}

async function Connections({ tenantId, result }: { tenantId: number; result: string | null }) {
  const { userId } = await getActor(tenantId);
  const [credentials, userConnected] = await Promise.all([
    db.integrationCredential.findMany({ where: { tenantId, isActive: true }, select: { integrationSlug: true } }),
    userId != null ? isCalendarConnected(tenantId, userId) : false,
  ]);
  return <Integrations connected={credentials.map((c) => c.integrationSlug)} calendar={{ redirectUri: gcalRedirectUri(), scope: GCAL_SCOPE, userConnected, result }} />;
}

async function Keys({ tenantId }: { tenantId: number }) {
  if ((await requirePermission(tenantId, "api_keys.manage")) !== null) return <p className={f.hint}>Only an admin can manage app keys.</p>;
  const [keys, log] = await Promise.all([listAppApiKeys(), listAppKeyAudit()]);
  return <ApiKeys keys={keys} log={log} />;
}
