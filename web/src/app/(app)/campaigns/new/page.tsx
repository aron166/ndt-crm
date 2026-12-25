// Campaigns > New campaign.
import Link from "next/link";
import { PageHeader } from "@/components/astryx/PageHeader";
import k from "@/components/astryx/page.module.css";
import { db } from "@/lib/db";
import { CreateCampaignForm } from "./CreateCampaignForm";
import { currentTenantId } from "@/lib/access/current";
import { worksInTenant } from "@/lib/access/membership";

export const dynamic = "force-dynamic";

export default async function NewCampaignPage() {
  const tenantId = await currentTenantId();
  // id 1 "Migration" is the import system user, never an owner.
  const users = await db.user.findMany({ where: { ...worksInTenant(tenantId), name: { not: "Migration" } }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  return (
    <div className="mount">
      <Link href="/campaigns" className={k.back}>Campaigns</Link>
      <PageHeader title="New campaign" help="You pick the type now; the steps follow from it." />
      <CreateCampaignForm users={users} />
    </div>
  );
}
