import Link from "next/link";
import { Badge } from "@astryxdesign/core/Badge";
import { SaleTrack } from "@/components/sale-line/SaleLine";
import { MAX_ATTEMPTS } from "@/lib/leads/lifecycle";
import { TIER_LABEL, isTier } from "@/lib/leads/tier";
import { dueLabel } from "../../_today/today";
import { CallButton } from "./CallButton";
import type { GroupKey, QueueRow as Row } from "./queue-data";
import s from "./queue.module.css";

/** Who, what comes next and when, how far the sale is, and the call. */
export function QueueRow({ row, group, now, stageLabel }: { row: Row; group: GroupKey; now: Date; stageLabel: string | null }) {
  const sub = [row.personName !== row.name ? row.personName : null, row.role, row.town].filter(Boolean).join(", ");
  const due = row.nextDue && !row.held ? dueLabel(row.nextDue, now) : null;
  return (
    <div className={s.qrow} data-u={group}>
      <div className={s.cell}>
        <span className={s.nameLine}>
          <Link href={`/leads/${row.id}`} className={s.name}>{row.name}</Link>
          {isTier(row.tier) && <Badge variant="neutral" label={TIER_LABEL[row.tier]} />}
        </span>
        {sub && <span className={s.muted}>{sub}</span>}
      </div>
      <div className={s.cell}>
        {/* PROPOSAL copy */}
        <span className={s.strong}>{row.held ? "Ellenőrzésre vár" : row.nextAction || "Nincs megadott következő lépés"}</span>
        <span className={s.meta}>
          {due && <strong className={due.late ? s.lateText : undefined}>{due.text}</strong>}
          {row.attempts > 0 && <span className={s.muted} aria-label={`${row.attempts}. kísérlet a ${MAX_ATTEMPTS}-ból`}>{row.attempts}/{MAX_ATTEMPTS} hívás</span>}
        </span>
      </div>
      {stageLabel ? <SaleTrack stage={row.status} label={stageLabel} /> : <span />}
      <CallButton id={row.id} name={row.name} phone={row.held ? null : row.phone} primary={false} />
    </div>
  );
}
