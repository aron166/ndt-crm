import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getQuote } from "@/app/actions/quotes";
import { getCostRates } from "@/app/actions/cost-rates";
import { QuoteBuilderClient } from "./QuoteBuilderClient";
import { currentTenantId } from "@/lib/access/current";

export const dynamic = "force-dynamic";

export default async function QuoteDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const tenantId = await currentTenantId();
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();

  const quote = await getQuote(parseInt(id, 10));
  if (!quote) notFound();

  // Active contacts at the quote's company → recipient dropdown.
  const contacts = quote.companyId == null ? [] : await db.contact.findMany({
    where: { companyId: quote.companyId, endedAt: null, tenantId, person: { deletedAt: null } },
    select: { person: { select: { id: true, firstName: true, lastName: true } } },
    orderBy: { person: { lastName: "asc" } },
  });
  const rates = await getCostRates();

  return (
    <QuoteBuilderClient
      quote={quote}
      contacts={quote.companyId == null ? (quote.personId == null ? [] : [{ id: quote.personId, name: quote.personName ?? "-" }]) : contacts.map((c) => ({ id: c.person.id, name: `${c.person.lastName} ${c.person.firstName}`.trim() }))}
      rates={rates}
    />
  );
}
