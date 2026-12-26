import { FilterRow } from "@/components/frame/FilterRow";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { currentTenantId } from "@/lib/access/current";
import { getFilterOptions, getLibrary } from "@/lib/content/queries";
import { contentHref } from "@/lib/content/views";
import { ContentFilters } from "../ContentFilters";
import { Pages } from "../Pages";
import { LiveList } from "./LiveList";

export const metadata = { title: "Live content" };
export const dynamic = "force-dynamic";

type Search = { category?: string; campaign?: string; format?: string; page?: string };

export default async function MarketingLivePage({ searchParams }: { searchParams: Promise<Search> }) {
  const tenantId = await currentTenantId();
  const sp = await searchParams;
  const [library, options] = await Promise.all([
    getLibrary(tenantId, { category: sp.category, campaignId: sp.campaign ? Number(sp.campaign) : undefined, format: sp.format, page: sp.page ? Number(sp.page) : undefined }),
    getFilterOptions(tenantId),
  ]);
  const on = [sp.category, sp.campaign, sp.format].filter(Boolean).length;
  const whole = library.page === 1 && !library.hasMore;
  return (
    <>
      <PageHeader at="/marketing/live" facts={whole && library.rows.length > 0 && <span>{library.rows.length} live</span>} />
      <Sheet>
        <FilterRow label="Live content" active={on} filters={<ContentFilters path="/marketing/live" {...options} />} />
        <LiveList rows={library.rows} empty={on ? "No live content matches these filters." : "Nothing is live yet."} />
        <Pages page={library.page} hasMore={library.hasMore} href={(n) => contentHref("/marketing/live", { ...sp }, { page: String(n) })} />
      </Sheet>
    </>
  );
}
