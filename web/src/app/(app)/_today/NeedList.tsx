import Link from "next/link";
import { Phone } from "lucide-react";
import { SectionHead } from "@/components/frame/SectionHead";
import { money } from "@/lib/money";
import { telHref } from "@/lib/phone";
import { Dial } from "./Dial";
import { shownOf, type Need } from "./needs";
import { TickDone } from "./TickDone";
import s from "./need-list.module.css";

export interface More { href: string; text: string }

/** One group of what is due: when, who, what, how much, and the one thing to do about it. The row opens the record. */
export function NeedList({ id, title, rows, all, allHref, backlog, more = [], count }: {
  /** Names the group in the address: ?all=<id> shows every row of it. */
  id: string;
  title: string; rows: Need[]; all: boolean; allHref: string;
  /** Late for long: only the first few, so it does not bury what comes after it. */
  backlog?: boolean;
  /** What is not in the rows: past a limit, or without a date. */
  more?: More[];
  count: number;
}) {
  if (rows.length === 0 && more.length === 0) return null;
  const shown = shownOf(rows, all, backlog), links = [...(shown.more > 0 ? [{ href: allHref, text: `${shown.more} more` }] : []), ...more];
  return (
    <section className={s.group} aria-labelledby={id}>
      <SectionHead id={id} title={title} count={count || null} />
      {shown.rows.some((r) => r.amount != null) && <span className={s.net}>Net</span>}
      {shown.rows.length > 0 && <ul className={s.list}>{shown.rows.map((r) => <Row key={r.key} r={r} />)}</ul>}
      {links.length > 0 && <p className={s.more}>{links.map((l) => <Link key={l.text} href={l.href} className="btn-text">{l.text}</Link>)}</p>}
    </section>
  );
}

function Row({ r }: { r: Need }) {
  return (
    <li className={s.row}>
      <span className={s.when} data-late={r.late || undefined}>{r.when}</span>
      <Link href={r.href} className={s.name} title={r.name}>{r.name}</Link>
      <span className={s.what} title={[r.what, r.about].filter(Boolean).join(", ") || undefined}>{r.what}</span>
      <span className={s.amount}>{r.amount != null && money(r.amount)}</span>
      <Act r={r} />
    </li>
  );
}

function Act({ r: { verb, name, href } }: { r: Need }) {
  if (verb.do === "call") {
    return verb.phone && telHref(verb.phone)
      ? <Dial phone={verb.phone} name={name} href={href} className={s.act}><Phone aria-hidden /><span>{verb.phone}</span></Dial>
      : <span className={s.none}>No number</span>;
  }
  if (verb.do === "done") {
    const { id, title, type, companyId, personId, leadId, context } = verb.task;
    return <TickDone task={{ id, title, type, companyId, personId, leadId, companyName: companyId != null ? context ?? undefined : undefined }} className={s.act} />;
  }
  return <Link href={href} className={s.act} data-plain aria-label={`${verb.label}: ${name}`}>{verb.label}</Link>;
}
