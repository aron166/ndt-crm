import { getLibrary, getFilterOptions } from "@/lib/content/queries";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { LibraryClient } from "./LibraryClient";
import { currentTenantId } from "@/lib/access/current";

export const dynamic = "force-dynamic";

interface SearchParams {
  category?: string;
  campaign?: string;
  format?: string;
  page?: string;
}

export default async function MarketingLivePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const tenantId = await currentTenantId();
  const params = await searchParams;
  const filter = {
    category: params.category,
    campaignId: params.campaign ? Number(params.campaign) : undefined,
    format: params.format,
    page: params.page ? Number(params.page) : undefined,
  };
  const [library, filterOptions] = await Promise.all([
    getLibrary(tenantId, filter),
    getFilterOptions(tenantId),
  ]);

  return (
    <>
      <PageHeader at="/marketing/live" />
      <Sheet pad>
      <LibraryClient
        rows={library.rows}
        filterOptions={filterOptions}
        page={library.page}
        hasMore={library.hasMore}
      />
      </Sheet>
    </>
  );
}
