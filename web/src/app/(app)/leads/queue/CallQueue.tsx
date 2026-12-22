import Link from "next/link";
import { leadStatusLabel, type LeadStatusDef } from "@/lib/leads/statuses";
import { groupQueue, type GroupKey, type QueueRow as Row } from "./queue-data";
import { QueueRow } from "./QueueRow";
import s from "./queue.module.css";

export function CallQueue({
  groups, statuses, now, recall, lost, owner, ownerName, total, loaded, stage,
}: {
  /** The station of the line this list is cut to, by name. */
  stage: { label: string; allHref: string } | null;
  groups: ReturnType<typeof groupQueue<Row>>;
  statuses: LeadStatusDef[];
  now: Date;
  recall: number;
  lost: number;
  owner: string; // "me" | "all" | user id
  ownerName: string | null;
  total: number;
  loaded: number;
}) {
  return (
    <div>
      {groups.length === 0 ? (
        <div className={s.empty}>
          {/* PROPOSAL copy */}
          <span>
            {stage ? `Nincs lead ebben a szakaszban: ${stage.label}.`
              : owner === "me" ? "Nincs rád osztott nyitott lead."
              : owner === "all" ? "Nincs nyitott lead."
              : `${ownerName ?? "Ennek a felhasználónak"} nevén nincs nyitott lead.`}
          </span>
          {stage ? <Link href={stage.allHref} className={s.link}>Minden szakasz</Link> : owner !== "all" && <Link href="/leads?view=queue&owner=all" className={s.link}>Mindenki listája</Link>}
        </div>
      ) : (
        groups.map((g) => (
          <section key={g.key} className={s.group} aria-labelledby={`g-${g.key}`}>
            <div className={s.groupHead}>
              <h2 id={`g-${g.key}`} className={s.groupTitle}>{g.label}</h2>
              <span className={s.muted}>{g.rows.length} lead</span> {/* PROPOSAL copy */}
            </div>
            {g.rows.map((r) => (
              <QueueRow
                key={r.id} row={r} group={g.key as GroupKey} now={now}
                stageLabel={r.status ? leadStatusLabel(r.status, statuses) : null}
              />
            ))}
          </section>
        ))
      )}
      {total > loaded && (
        <span className={s.muted}>{loaded} / {total} lead látszik, a legsürgősebbek.</span> /* PROPOSAL copy */
      )}
      <div className={s.footer}>
        {/* PROPOSAL copy */}
        <Link href="/leads?view=recall" className={s.link}>{leadStatusLabel("recall", statuses)}: {recall} lead</Link>
        <Link href="/leads?view=lost" className={s.link}>{leadStatusLabel("lost", statuses)}: {lost}</Link>
      </div>
    </div>
  );
}
