import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { sessionClaims } from "@/lib/supabase/claims";
import { AppShell } from "@/components/layout/AppShell";
import { db } from "@/lib/db";
import { lateCounts } from "@/lib/late";
import { getActor, NOT_A_CRM_USER } from "@/lib/actor";
import { countPendingForReviewer } from "@/lib/content/queries";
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

  const [late, marketingReviewCount, permissions, business, me] = await Promise.all([
    lateCounts(tenantId),
    countPendingForReviewer(tenantId, userId),
    userPermissions(tenantId, userId),
    db.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
    db.user.findUnique({ where: { id: userId }, select: { name: true } }),
  ]);

  return (
    <AppShell
      person={me?.name || (claims.email ?? "")}
      business={business?.name ?? ""}
      permissions={permissions}
      late={late}
      marketingReviewCount={marketingReviewCount}
    >
      {children}
    </AppShell>
  );
}
