import { db } from "@/lib/db";
import { en } from "@/lib/en";
import { getLeadStatuses } from "@/lib/leads/queries";
import { serializeDates } from "@/lib/serialize";
import { AutomationsClient } from "./AutomationsClient";
import { CAMPAIGN_TRIGGERS } from "@/lib/automations/types";

const TENANT_ID = 1;

export default async function AutomationsPage() {
  const [rules, leadStatuses, pipelines, users] = await Promise.all([
    db.automationRule.findMany({
      // Campaign rules live on their campaign's Automations tab (item 5).
      where: { tenantId: TENANT_ID, triggerType: { notIn: [...CAMPAIGN_TRIGGERS] } },
      orderBy: { createdAt: "asc" },
    }),
    getLeadStatuses(TENANT_ID),
    db.pipeline.findMany({
      where: { tenantId: TENANT_ID, isArchived: false },
      orderBy: { position: "asc" },
      select: {
        name: true,
        stages: { orderBy: { position: "asc" }, select: { id: true, name: true } },
      },
    }),
    db.user.findMany({ where: { tenantId: TENANT_ID, email: { not: { endsWith: "@system" } } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  // Flatten stages across pipelines for the stage selects (label keeps the
  // pipeline name so duplicate stage names stay distinguishable).
  const stages = pipelines.flatMap((p) =>
    p.stages.map((s) => ({ id: s.id, label: `${en(p.name)} · ${en(s.name)}` })),
  );

  return (
    <div className="mount">
      <AutomationsClient
        rules={serializeDates(rules)}
        leadStatuses={leadStatuses.map((s) => ({ key: s.key, label: en(s.label) }))}
        stages={stages}
        users={users}
      />
    </div>
  );
}
