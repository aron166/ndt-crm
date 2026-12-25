import { db } from "@/lib/db";
import { SettingsClient } from "./SettingsClient";
import { getActor, requireAdmin } from "@/lib/actor";
import { listAppApiKeys, listAppKeyAudit } from "@/app/actions/app-keys";
import { gcalRedirectUri, isCalendarConnected, GCAL_SCOPE } from "@/lib/integrations/google-calendar";

const TENANT_ID = 1;

// The Explee sync button runs in this page's time limit: the same as its cron route.
export const maxDuration = 60;

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ gcal?: string }> }) {
  const { gcal } = await searchParams;
  const { userId } = await getActor(TENANT_ID);
  const canManageKeys = (await requireAdmin(TENANT_ID)) === null;
  const [tenant, credentials, appKeys, keyAudit, userConnected] = await Promise.all([
    db.tenant.findFirst({ where: { id: TENANT_ID } }),
    db.integrationCredential.findMany({ where: { tenantId: TENANT_ID } }),
    canManageKeys ? listAppApiKeys() : Promise.resolve([]),
    canManageKeys ? listAppKeyAudit() : Promise.resolve([]),
    userId != null ? isCalendarConnected(TENANT_ID, userId) : false,
  ]);

  const connectedSlugs = new Set(credentials.filter((c) => c.isActive).map((c) => c.integrationSlug));

  return (
    <SettingsClient
      tenant={tenant ? { id: tenant.id, name: tenant.name, slug: tenant.slug } : null}
      connectedIntegrations={Array.from(connectedSlugs)}
      appKeys={appKeys}
      canManageKeys={canManageKeys}
      keyAudit={keyAudit}
      calendar={{ redirectUri: gcalRedirectUri(), scope: GCAL_SCOPE, userConnected, result: gcal ?? null }}
    />
  );
}
