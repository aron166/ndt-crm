import { getQuotes } from "@/app/actions/quotes";
import { QuotesClient } from "./QuotesClient";

export const metadata = { title: "Ajánlatok: Helm CRM" };
export const dynamic = "force-dynamic";

export default async function QuotesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const [quotes, { status }] = await Promise.all([getQuotes(), searchParams]);
  return <QuotesClient quotes={quotes} status={status} />;
}
