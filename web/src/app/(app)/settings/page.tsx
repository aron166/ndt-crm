import { db } from "@/lib/db";
import { SettingsClient } from "./SettingsClient";
import { getActor, requirePermission } from "@/lib/actor";
import { listAppApiKeys, listAppKeyAudit } from "@/app/actions/app-keys";
import { gcalRedirectUri, isCalendarConnected, GCAL_SCOPE } from "@/lib/integrations/google-calendar";
import { currentTenantId } from "@/lib/access/current";

// The Explee sync button runs in this page's time limit: the same as its cron route.
export const maxDuration = 60;

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ gcal?: string }> }) {
  const tenantId = await currentTenantId();
  const { gcal } = await searchParams;
  const { userId } = await getActor(tenantId);
  const canManageKeys = (await requirePermission(tenantId, "api_keys.manage")) === null;
  const [tenant, credentials, appKeys, keyAudit, userConnected] = await Promise.all([
    db.tenant.findFirst({ where: { id: tenantId } }),
    db.integrationCredential.findMany({ where: { tenantId } }),
    canManageKeys ? listAppApiKeys() : Promise.resolve([]),
    canManageKeys ? listAppKeyAudit() : Promise.resolve([]),
    userId != null ? isCalendarConnected(tenantId, userId) : false,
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
