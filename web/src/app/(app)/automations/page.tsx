import { db } from "@/lib/db";
import { en } from "@/lib/en";
import { getLeadStatuses } from "@/lib/leads/queries";
import { serializeDates } from "@/lib/serialize";
import { AutomationsClient } from "./AutomationsClient";
import { CAMPAIGN_TRIGGERS } from "@/lib/automations/types";
import { currentTenantId } from "@/lib/access/current";
import { worksInTenant } from "@/lib/access/membership";
import { SettingsGate } from "@/components/access/Access";

export default async function AutomationsPage() {
  const tenantId = await currentTenantId();
  const [rules, leadStatuses, pipelines, users] = await Promise.all([
    db.automationRule.findMany({
      // Campaign rules live on their campaign's Automations tab (item 5).
      where: { tenantId, triggerType: { notIn: [...CAMPAIGN_TRIGGERS] } },
      orderBy: { createdAt: "asc" },
    }),
    getLeadStatuses(tenantId),
    db.pipeline.findMany({
      where: { tenantId, isArchived: false },
      orderBy: { position: "asc" },
      select: {
        name: true,
        stages: { orderBy: { position: "asc" }, select: { id: true, name: true } },
      },
    }),
    db.user.findMany({ where: { ...worksInTenant(tenantId), email: { not: { endsWith: "@system" } } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  // Flatten stages across pipelines for the stage selects (label keeps the
  // pipeline name so duplicate stage names stay distinguishable).
  const stages = pipelines.flatMap((p) =>
    p.stages.map((s) => ({ id: s.id, label: `${en(p.name)} · ${en(s.name)}` })),
  );

  return (
    <div className="mount">
      <SettingsGate><AutomationsClient
        rules={serializeDates(rules)}
        leadStatuses={leadStatuses.map((s) => ({ key: s.key, label: en(s.label) }))}
        stages={stages}
        users={users}
      /></SettingsGate>
    </div>
  );
}
