import { db } from "@/lib/db";
import { SettingsClient } from "./SettingsClient";
import { listAppApiKeys } from "@/app/actions/app-keys";
import { getActor } from "@/lib/actor";
import { gcalRedirectUri, isCalendarConnected, GCAL_SCOPE } from "@/lib/integrations/google-calendar";

const TENANT_ID = 1;

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ gcal?: string }> }) {
  const { gcal } = await searchParams;
  const { userId } = await getActor(TENANT_ID);
  const [tenant, credentials, appKeys, userConnected] = await Promise.all([
    db.tenant.findFirst({ where: { id: TENANT_ID } }),
    db.integrationCredential.findMany({ where: { tenantId: TENANT_ID } }),
    listAppApiKeys(),
    userId != null ? isCalendarConnected(TENANT_ID, userId) : false,
  ]);

  const connectedSlugs = new Set(credentials.filter((c) => c.isActive).map((c) => c.integrationSlug));

  return (
    <SettingsClient
      tenant={tenant ? { id: tenant.id, name: tenant.name, slug: tenant.slug } : null}
      connectedIntegrations={Array.from(connectedSlugs)}
      appKeys={appKeys}
      calendar={{ redirectUri: gcalRedirectUri(), scope: GCAL_SCOPE, userConnected, result: gcal ?? null }}
    />
  );
}
