import { notFound, redirect } from "next/navigation";
import { getQuote } from "@/app/actions/quotes";
import { OldQuote } from "./OldQuote";

export const metadata = { title: "Offer: Helm CRM" };
export const dynamic = "force-dynamic";

/** An offer lives on its opportunity. Only the ones once built by hand still have a page here, to read. */
export default async function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();

  const quote = await getQuote(parseInt(id, 10));
  if (!quote) notFound();
  if (quote.leadId != null && quote.template) redirect(`/leads/${quote.leadId}`);
  return <OldQuote quote={quote} />;
}
