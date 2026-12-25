import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { sessionClaims } from "@/lib/supabase/claims";
import { AppShell } from "@/components/layout/AppShell";
import { db } from "@/lib/db";
import { serializeDates } from "@/lib/serialize";
import { getActor, NOT_A_CRM_USER } from "@/lib/actor";
import { countPendingForReviewer } from "@/lib/content/queries";
import { SIDE_STAGES } from "@/lib/leads/lifecycle";
import { doNotCallIds } from "@/lib/leads/do-not-call";
import { notHeldContact } from "@/lib/leads/reply-check";
import { currentTenantId } from "@/lib/access/current";
import { userPermissions } from "@/lib/access/membership";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const claims = await sessionClaims(supabase);
  if (!claims) redirect("/login");

  const tenantId = await currentTenantId();
  const { userId } = await getActor(tenantId);
  // A Supabase session is not a CRM user: signups are open, and an active membership
  // is the allow-list. Without one, nothing inside the app renders (Vanda, #100).
  if (userId == null) {
    return (
      <main style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: 24, textAlign: "center" }}>
        <p style={{ maxWidth: 420, fontSize: 16, color: "var(--ui-text-muted)" }}>{NOT_A_CRM_USER}</p>
      </main>
    );
  }

  // Replies waiting for a check are nobody's late call.
  const held = await doNotCallIds(tenantId);
  const [overdueCount, overdueLeadCount, defaultPipeline, marketingReviewCount, permissions, business] = await Promise.all([
    db.task.count({
      where: {
        tenantId,
        status: { in: ["created", "not_started", "in_progress"] },
        dueDate: { lt: new Date(new Date().toDateString()) },
        parentTaskId: null,
        AND: [notHeldContact(held)],
      },
    }),
    db.lead.count({
      // Same calls as the Mai hívólista queue, which opens on "my leads": open, not converted, not parked in recall.
      where: {
        tenantId, id: { notIn: held }, assignedToId: userId, outcome: "open", convertedDealId: null, nextDue: { lt: new Date() },
        OR: [{ status: null }, { status: { notIn: [...SIDE_STAGES] } }],
      },
    }),
    db.pipeline.findFirst({
      where: { tenantId, isArchived: false },
      include: { stages: { orderBy: { position: "asc" } }, customFields: { orderBy: { position: "asc" } } },
      orderBy: { position: "asc" },
    }),
    countPendingForReviewer(tenantId, userId),
    userPermissions(tenantId, userId),
    db.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
  ]);

  return (
    <AppShell
      email={claims.email ?? ""}
      business={business?.name ?? ""}
      permissions={permissions}
      overdueCount={overdueCount}
      overdueLeadCount={overdueLeadCount}
      marketingReviewCount={marketingReviewCount}
      defaultPipeline={defaultPipeline ? serializeDates(defaultPipeline) : null}
    >
      {children}
    </AppShell>
  );
}
