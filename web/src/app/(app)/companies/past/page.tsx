import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader, Seg } from "@/components/astryx/PageHeader";
import k from "@/components/astryx/page.module.css";
import { CallButton } from "../../leads/queue/CallButton";
import s from "../../_today/today.module.css";
import { PAST_GROUPS, type PastRow } from "./past";
import { getPastCustomers } from "./queries";

const PAGE_SIZE = 30;

/** Régi ügyfelek: companies we have already invoiced, the warmest call list there is. All copy is PROPOSAL. */
export default async function PastCustomersPage({ searchParams }: { searchParams: Promise<{ page?: string; group?: string }> }) {
  const params = await searchParams;
  const all = await getPastCustomers(new Date());
  const group = PAST_GROUPS.find((g) => g.key === params.group) ?? PAST_GROUPS[0];
  const inGroup = all.filter((r) => r.group === group.key);
  const pages = Math.max(1, Math.ceil(inGroup.length / PAGE_SIZE));
  const asked = Number.parseInt(params.page ?? "1", 10);
  const page = Number.isFinite(asked) ? Math.min(Math.max(1, asked), pages) : 1;
  const rows = inGroup.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const newest = all.reduce((y, r) => Math.max(y, r.lastYear ?? 0), 0);
  const withPhone = inGroup.filter((r) => r.phone).length;
  const href = (key: string, p = 1) => `/companies/past?group=${key}${p > 1 ? `&page=${p}` : ""}`;

  return (
    <div className={`mount ${s.page}`}>
      <Link href="/" className={s.link}><ArrowLeft size={16} aria-hidden style={{ marginInlineEnd: 6 }} />Vissza a mai listához</Link>
      <PageHeader
        title="Régi ügyfelek"
        help={inGroup.length > 0 ? `${inGroup.length} cég, amelynek már számláztunk. Ebből ${withPhone} cégnél van telefonszám.` : undefined}
        filters={
          <Seg
            label="Ügyfélkör" current={group.key}
            items={PAST_GROUPS.map((g) => ({ key: g.key, label: `${g.label} · ${all.filter((r) => r.group === g.key).length}`, href: href(g.key) }))}
          />
        }
      />
      {newest > 0 && (
        <p className={s.note}>
          A CRM-ben a legfrissebb számla éve {newest}. A nevek és a telefonszámok azóta változhattak.
        </p>
      )}
      {rows.length === 0 ? (
        <div className={s.empty}>
          <span>{all.length === 0 ? "Még nincs olyan cég, amelyhez számla tartozik." : "Ebben a csoportban nincs régi ügyfél."}</span>
          <Link href="/companies" className={s.link}>Összes cég</Link>
        </div>
      ) : (
        <ul className={s.list}>{rows.map((r) => <Row key={r.id} row={r} />)}</ul>
      )}
      {pages > 1 && (
        <nav className={k.pager} aria-label="Lapozás">
          {page > 1 ? <Link href={href(group.key, page - 1)} className={s.link}>Előző</Link> : <span />}
          <span className={s.muted}>{page}. oldal, összesen {pages}</span>
          {page < pages ? <Link href={href(group.key, page + 1)} className={s.link}>Következő</Link> : <span />}
        </nav>
      )}
    </div>
  );
}

function Row({ row }: { row: PastRow }) {
  const href = `/companies/${row.id}`;
  return (
    <li className={`${s.row} ${s.compact}`}>
      <Link href={href} className={s.body}>
        <span className={s.name}>{row.name}</span>
        <span className={s.muted}>{[row.city, row.contact ?? "nincs kapcsolattartó"].filter(Boolean).join(" · ")}</span>
        <span className={s.due}>
          <strong>{row.invoices} számla</strong>
          {row.lastYear && <span>utolsó számla: {row.lastYear}</span>}
        </span>
      </Link>
      <div className={s.call}>
        <CallButton id={row.id} name={row.name} phone={row.phone} primary={false} href={href} />
        <span className={s.number}>{row.phone ?? "Nincs telefonszám"}</span>
      </div>
    </li>
  );
}
