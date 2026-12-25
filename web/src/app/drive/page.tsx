import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { sessionClaims } from "@/lib/supabase/claims";
import { getActor } from "@/lib/actor";
import { getDriveQueue } from "@/lib/leads/drive";
import { getScriptVariants } from "@/lib/leads/queries";
import { DriveScreen } from "./DriveScreen";
import { AstryxProviders } from "@/components/layout/AstryxProviders";
import { currentTenantId } from "@/lib/access/current";

// /drive — in-car, single-screen lead caller. Deliberately OUTSIDE the
// (app) route group: no sidebar, no AppShell, own auth check (same pattern
// as (app)/layout.tsx, just without the shell).

export const dynamic = "force-dynamic";

export default async function DrivePage() {
  const supabase = await createClient();
  const claims = await sessionClaims(supabase);
  if (!claims) redirect("/login");
  // A session only proves a Supabase login — logLeadCall additionally
  // requires a CRM users row (userLeadCtx), so the read gate should match.
  const tenantId = await currentTenantId();
  const { userId } = await getActor(tenantId);
  if (userId == null) redirect("/login");

  const [queue, scriptVariants] = await Promise.all([getDriveQueue(tenantId, 25), getScriptVariants(tenantId)]);

  return (
    <AstryxProviders>
      <DriveScreen initialQueue={queue} scriptVariants={scriptVariants} />
    </AstryxProviders>
  );
}
