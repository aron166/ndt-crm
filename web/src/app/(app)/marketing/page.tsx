import Link from "next/link";
import { LayoutGrid, List } from "lucide-react";
import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { Empty } from "@/components/frame/Empty";
import { FilterRow } from "@/components/frame/FilterRow";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { Switch } from "@/components/frame/Switch";
import f from "@/components/frame/form.module.css";
import { currentTenantId } from "@/lib/access/current";
import { getActor } from "@/lib/actor";
import { UI } from "@/lib/content/labels";
import { getFilterOptions, getInbox } from "@/lib/content/queries";
import { contentHref, shownRows } from "@/lib/content/views";
import { ContentBoard } from "./ContentBoard";
import { ContentFilters } from "./ContentFilters";
import { ContentList } from "./ContentList";
import { Pages } from "./Pages";
import { ReviewerSettings } from "./ReviewerSettings";

export const metadata = { title: "Marketing" };
export const dynamic = "force-dynamic";

type Search = { category?: string; campaign?: string; format?: string; status?: string; view?: string; mine?: string; page?: string };

export default async function MarketingPage({ searchParams }: { searchParams: Promise<Search> }) {
  const tenantId = await currentTenantId();
  const sp = await searchParams;
  const { userId } = await getActor(tenantId);
  if (userId == null) return <><PageHeader at="/marketing" /><Sheet><p className={f.note}>{UI.notReviewer}</p></Sheet></>;

  const asked = Number(sp.page);
  const [sections, options] = await Promise.all([
    getInbox(tenantId, userId, {
      category: sp.category, campaignId: sp.campaign ? Number(sp.campaign) : undefined, format: sp.format, status: sp.status,
      page: Number.isInteger(asked) && asked > 0 ? asked : 1,
    }),
    getFilterOptions(tenantId),
  ]);
  const list = sp.view === "list";
  // Someone who does not review sees everything first, not an empty list.
  const mine = sp.mine ? sp.mine !== "0" : sections.isReviewer;
  const forMe = shownRows(sections, true), all = shownRows(sections, false), rows = mine ? forMe : all;
  const href = (next: Record<string, string>) => contentHref("/marketing", { ...sp }, next);
  const on = [sp.category, sp.campaign, sp.format, sp.status].filter(Boolean).length;
  const nothing = all.length === 0 && on === 0 && sections.page === 1 && !sections.hasMore, noReviewers = sections.reviewers.length === 0;
  const count = (n: number) => (sections.page > 1 || sections.hasMore ? undefined : n); // a part of the items is no count
  return (
    <>
      <RefreshOnFocus />
      <PageHeader at="/marketing" quiet={!noReviewers && <ReviewerSettings />} />
      <Sheet>
        {nothing ? (noReviewers
          ? <Empty action={<ReviewerSettings label="Set reviewers" />}>{UI.noReviewers}</Empty>
          : <Empty action={<Link href="/campaigns" className="btn">Open campaigns</Link>}>No content yet. It comes in with a campaign.</Empty>) : <>
        <FilterRow label="Whose" current={mine ? "mine" : "all"}
          views={[{ key: "mine", label: "For me", href: href({ mine: "1" }), count: count(forMe.length) }, { key: "all", label: "All", href: href({ mine: "0" }), count: count(all.length) }]}
          active={on} filters={<ContentFilters path="/marketing" {...options} status />}
          end={<Switch label="Layout" current={list ? "list" : "board"} items={[
            { key: "board", label: UI.boardView, href: href({ view: "board" }), icon: <LayoutGrid aria-hidden /> },
            { key: "list", label: UI.listView, href: href({ view: "list" }), icon: <List aria-hidden /> },
          ]} />} />
        {noReviewers ? <Empty action={<ReviewerSettings label="Set reviewers" />}>{UI.noReviewers}</Empty>
          : sections.reviewers.length < 2 && <p className={f.note}>One reviewer is set, so content that needs two cannot go live.</p>}
        {list ? <ContentList rows={rows} grouped={!mine} empty={mine ? UI.nothingForYou : "No content here."} /> : <ContentBoard rows={rows} />}
        <Pages page={sections.page} hasMore={sections.hasMore} href={(n) => href({ page: String(n) })} />
        </>}
      </Sheet>
    </>
  );
}
