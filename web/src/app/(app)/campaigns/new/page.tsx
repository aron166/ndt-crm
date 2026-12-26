// Campaigns > New campaign.
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { db } from "@/lib/db";
import { CreateCampaignForm } from "./CreateCampaignForm";
import { currentTenantId } from "@/lib/access/current";
import { worksInTenant } from "@/lib/access/membership";

export const metadata = { title: "New campaign" };
export const dynamic = "force-dynamic";

export default async function NewCampaignPage() {
  const tenantId = await currentTenantId();
  // id 1 "Migration" is the import system user, never an owner.
  const users = await db.user.findMany({ where: { ...worksInTenant(tenantId), name: { not: "Migration" } }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  return (
    <>
      <PageHeader at="/campaigns" record="New campaign" />
      <Sheet narrow><CreateCampaignForm users={users} /></Sheet>
    </>
  );
}
