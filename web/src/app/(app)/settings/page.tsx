import { listAppApiKeys, listAppKeyAudit } from "@/app/actions/app-keys";
import { Fact } from "@/components/frame/Fact";
import { Facts } from "@/components/frame/Facts";
import { PageHeader } from "@/components/frame/PageHeader";
import { Section } from "@/components/frame/Section";
import { Sheet } from "@/components/frame/Sheet";
import f from "@/components/frame/form.module.css";
import { currentTenantId } from "@/lib/access/current";
import { getActor, requirePermission } from "@/lib/actor";
import { db } from "@/lib/db";
import { GCAL_SCOPE, gcalRedirectUri, isCalendarConnected } from "@/lib/integrations/google-calendar";
import { ApiKeys } from "./ApiKeys";
import { Integrations } from "./Integrations";

type Search = Promise<{ gcal?: string; tab?: string }>;
const TITLE = { general: "Settings", integrations: "Integrations", apikeys: "API keys" };
/** Google sends the person back here with its answer, which stands on the integrations. */
const tabOf = ({ gcal, tab }: { gcal?: string; tab?: string }) => (tab === "integrations" || tab === "apikeys" ? tab : gcal ? "integrations" : "general");

export const generateMetadata = async ({ searchParams }: { searchParams: Search }) => ({ title: TITLE[tabOf(await searchParams)] });

export default async function SettingsPage({ searchParams }: { searchParams: Search }) {
  const tenantId = await currentTenantId();
  const search = await searchParams;
  const tab = tabOf(search);
  return (
    <>
      <PageHeader at={tab === "general" ? "/settings" : `/settings?tab=${tab}`} />
      <Sheet narrow>{tab === "general" ? <General tenantId={tenantId} /> : tab === "apikeys" ? <Keys tenantId={tenantId} /> : <Connections tenantId={tenantId} result={search.gcal ?? null} />}</Sheet>
    </>
  );
}

async function General({ tenantId }: { tenantId: number }) {
  const tenant = await db.tenant.findUnique({ where: { id: tenantId }, select: { name: true, slug: true } });
  return (
    <Section title="Business">
      <Facts>
        <Fact label="Name">{tenant?.name ?? "-"}</Fact>
        <Fact label="Short name">{tenant?.slug ?? "-"}</Fact>
      </Facts>
    </Section>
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
