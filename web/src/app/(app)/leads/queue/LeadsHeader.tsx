import Link from "next/link";
import { Settings2 } from "lucide-react";
import { TIERS, TIER_LABEL, type LeadTier } from "@/lib/leads/tier";
import k from "@/components/astryx/page.module.css";
import { ViewSwitch } from "../ViewSwitch";
import s from "./queue.module.css";

export type LeadsViewName = "board" | "recall" | "lost" | "closed";

/** The board and the closed list: the same top line as the list, then what is shown and whose. The address is the state. */
export function LeadsHeader({ view, title, help, openCount, closedCount, owner, ownerHref, viewHref, tier, sideHref, actions }: {
  view: LeadsViewName;
  title: string;
  help?: string;
  openCount: number;
  closedCount: number;
  owner?: { current: string; users: { id: number; name: string }[] };
  ownerHref: (key: string) => string;
  /** Keeps the owner when the picture changes. */
  viewHref: (view: "queue" | "board" | "closed") => string;
  tier?: { current: LeadTier | null; href: (tier: LeadTier | null) => string };
  /** Keeps the owner and the tier. */
  sideHref?: (view: "recall" | "lost" | null) => string;
  actions?: React.ReactNode;
}) {
  const pill = (key: string, label: React.ReactNode, href: string, on: boolean, title?: string) => (
    <Link key={key} href={href} title={title} aria-current={on ? "page" : undefined} className={`${k.segItem} ${on ? k.segItemOn : ""}`}>{label}</Link>
  );
  return (
    <header>
      <h1 className={k.srOnly}>{title}</h1>
      <div className={s.top}>
        <ViewSwitch current={view === "closed" ? null : "board"} listHref={viewHref("queue")} boardHref={viewHref("board")} />
        {actions}
      </div>
      <div className={s.tools}>
        <nav className={k.seg} aria-label="Show">
          {pill("open", <>Open<span className={s.n}>{openCount}</span></>, sideHref?.(null) ?? viewHref("board"), view === "board")}
          {sideHref && pill("recall", "Call back", sideHref("recall"), view === "recall")}
          {sideHref && pill("lost", "Lost", sideHref("lost"), view === "lost")}
          {pill("closed", <>Closed<span className={s.n}>{closedCount}</span></>, viewHref("closed"), view === "closed")}
        </nav>
        {owner && (
          <nav className={k.seg} aria-label="Owner">
            {pill("me", "Mine", ownerHref("me"), owner.current === "me")}
            {pill("all", "Everyone", ownerHref("all"), owner.current === "all")}
            {owner.users.map((u) => pill(String(u.id), u.name, ownerHref(String(u.id)), owner.current === String(u.id)))}
          </nav>
        )}
        {tier && (
          <nav className={k.seg} aria-label="Tier">
            {pill("any", "Any tier", tier.href(null), tier.current === null)}
            {TIERS.map((t) => pill(t, t, tier.href(t), tier.current === t, TIER_LABEL[t]))}
          </nav>
        )}
        {tier && <Link href="/leads/setup" className={s.setup}><Settings2 size={16} aria-hidden />Stages</Link>}
        {help && <p className={k.help}>{help}</p>}
      </div>
    </header>
  );
}
