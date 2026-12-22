import { PageHeader, Seg } from "@/components/astryx/PageHeader";
import { MoreFilters } from "@/components/MoreFilters";
import s from "./queue.module.css";

export type LeadsViewName = "queue" | "board" | "closed";

/** One row on every view: which picture, the filters behind one button, and the new lead at the right end. PROPOSAL copy. */
export function LeadsHeader({ view, title, help, openCount, closedCount, owner, ownerHref, viewHref, filters, activeFilters = 0, actions }: {
  view: LeadsViewName;
  title: string;
  help?: string;
  openCount: number;
  closedCount: number;
  owner?: { current: string; users: { id: number; name: string }[] };
  ownerHref: (key: string) => string;
  /** Keeps the owner when the picture changes. */
  viewHref: (view: LeadsViewName) => string;
  filters?: React.ReactNode;
  activeFilters?: number;
  actions?: React.ReactNode;
}) {
  return (
    <PageHeader
      tab={view !== "closed"}
      title={title}
      help={help}
      actions={actions}
      filters={
        <>
          <Seg label="Nézet" current={view} items={[
            { key: "queue", label: `Lista · ${openCount}`, href: viewHref("queue") },
            { key: "board", label: "Tábla", href: viewHref("board") },
            { key: "closed", label: `Lezárt · ${closedCount}`, href: viewHref("closed") },
          ]} />
          {owner && (
            <MoreFilters active={activeFilters}>
              <span className={s.filterLabel}>Kinek a leadjei</span>
              <Seg label="Kinek a leadjei" current={owner.current} items={[
                { key: "me", label: "Enyém", href: ownerHref("me") },
                { key: "all", label: "Mindenki", href: ownerHref("all") },
                ...owner.users.map((u) => ({ key: String(u.id), label: u.name, href: ownerHref(String(u.id)) })),
              ]} />
              {filters}
            </MoreFilters>
          )}
        </>
      }
    />
  );
}
