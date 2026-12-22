import { notFound } from "next/navigation";
import { LeadDetail } from "./LeadDetail";

export default async function LeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Purely digits, or 404: "12abc", "1e9" and " 3 " must not silently become a valid id.
  if (!/^\d+$/.test(id)) notFound();
  return (await LeadDetail({ leadId: parseInt(id, 10) })) ?? notFound();
}
