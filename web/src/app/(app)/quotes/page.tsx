import { getQuotes } from "@/app/actions/quotes";
import { QuotesClient } from "./QuotesClient";

export const metadata = { title: "Offers" };
export const dynamic = "force-dynamic";

export default async function QuotesPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  const [quotes, { status, q }] = await Promise.all([getQuotes(), searchParams]);
  return <QuotesClient quotes={quotes} status={status} search={[q].flat()[0] ?? ""} />;
}
