import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/astryx/PageHeader";
import k from "@/components/astryx/page.module.css";
import { CallButton } from "../../leads/queue/CallButton";
import s from "../../_today/today.module.css";
import { REPEAT_MIN, type PastRow } from "./past";
import { getPastCustomers } from "./queries";

const PAGE_SIZE = 30;

/** Régi ügyfelek: companies we have already invoiced, the warmest call list there is. All copy is PROPOSAL. */
export default async function PastCustomersPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const all = await getPastCustomers(new Date());
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  const asked = Number.parseInt((await searchParams).page ?? "1", 10);
  const page = Number.isFinite(asked) ? Math.min(Math.max(1, asked), pages) : 1;
  const rows = all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const newest = all.reduce((y, r) => Math.max(y, r.lastYear ?? 0), 0);
  const withPhone = all.filter((r) => r.phone).length;
  const groups = [
    { key: "repeat", title: `Visszatérő ügyfelek (legalább ${REPEAT_MIN} számla)`, rows: rows.filter((r) => r.repeat) },
    { key: "other", title: "Többi ügyfél", rows: rows.filter((r) => !r.repeat) },
  ].filter((g) => g.rows.length > 0);

  return (
    <div className={`mount ${s.page}`}>
      <Link href="/" className={s.link}><ArrowLeft size={16} aria-hidden style={{ marginInlineEnd: 6 }} />Vissza a mai listához</Link>
      <PageHeader
        title="Régi ügyfelek"
        help={all.length > 0 ? `${all.length} cég, amelynek már számláztunk. Ebből ${withPhone} cégnél van telefonszám.` : undefined}
      />
      {newest > 0 && (
        <p className={s.note}>
          A CRM-ben a legfrissebb számla éve {newest}. A nevek és a telefonszámok azóta változhattak.
        </p>
      )}
      {all.length === 0 && (
        <div className={s.empty}>
          <span>Még nincs olyan cég, amelyhez számla tartozik.</span>
          <Link href="/companies" className={s.link}>Összes cég</Link>
        </div>
      )}
      {groups.map((g) => (
        <section key={g.key} className={s.section} aria-labelledby={`past-${g.key}`}>
          <h2 id={`past-${g.key}`} className={s.h2}>{g.title}</h2>
          <ul className={s.list}>{g.rows.map((r) => <Row key={r.id} row={r} />)}</ul>
        </section>
      ))}
      {pages > 1 && (
        <nav className={k.pager} aria-label="Lapozás">
          {page > 1 ? <Link href={`/companies/past?page=${page - 1}`} className={s.link}>Előző</Link> : <span />}
          <span className={s.muted}>{page}. oldal, összesen {pages}</span>
          {page < pages ? <Link href={`/companies/past?page=${page + 1}`} className={s.link}>Következő</Link> : <span />}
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
