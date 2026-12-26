import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { currentTenantId } from "@/lib/access/current";
import { customerName } from "@/lib/opportunities/customer";
import { MAIN_PERSON, withMain } from "@/lib/opportunities/main-contact";
import { LeadDetail } from "./LeadDetail";

interface Props { params: Promise<{ id: string }> }

/** The customer's name in the tab. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  if (!/^\d{1,9}$/.test(id)) return { title: "Opportunity" };
  const lead = withMain(await db.lead.findFirst({
    where: { id: Number(id), tenantId: await currentTenantId() },
    select: { subject: true, customFields: true, people: MAIN_PERSON, company: { select: { name: true } }, contact: { select: { person: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } } } } },
  }));
  return { title: lead ? customerName(lead) : "Opportunity" };
}

export default async function LeadDetailPage({ params }: Props) {
  const { id } = await params;
  // Purely digits, or 404: "12abc", "1e9" and " 3 " must not silently become a valid id.
  if (!/^\d+$/.test(id)) notFound();
  return (await LeadDetail({ leadId: parseInt(id, 10) })) ?? notFound();
}
