import Link from "next/link";
import { getActor } from "@/lib/actor";
import { PageHeader } from "@/components/astryx/PageHeader";
import k from "@/components/astryx/page.module.css";
import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { CallRow } from "./_today/CallRow";
import { ReplyChecks } from "./_today/ReplyChecks";
import { getToday } from "./_today/queries";
import { dueLabel } from "./_today/today";
import s from "./_today/today.module.css";

const TENANT_ID = 1;
const TASKS_SHOWN = 10;

/** Ma: who do I call now, and what did they ask. The old dashboard lives at /overview. All copy is PROPOSAL. */
export default async function TodayPage({ searchParams }: { searchParams: Promise<{ checks?: string }> }) {
  const now = new Date();
  const { userId } = await getActor(TENANT_ID);
  const { leads, callbacks, tasks, taskTotal, everyone, undated, undatedParked, moreLeads, moreCalls, checks, moreChecks } = await getToday(userId, now, (await searchParams).checks === "all");

  const date = new Intl.DateTimeFormat("hu-HU", {
    timeZone: "Europe/Budapest", year: "numeric", month: "long", day: "numeric", weekday: "long",
  }).format(now);
  const nothing = leads.length === 0 && callbacks.length === 0;
  const help = nothing
    ? "Mára nincs több hívnivalód."
    : everyone ? "Nincs hozzád rendelt lead, ezért mindenkiét látod." : "Fentről lefelé haladj.";

  return (
    <div className={`mount ${s.page}`}>
      <RefreshOnFocus />
      <PageHeader
        title="Ma" eyebrow={date} help={help}
        actions={<Link href="/companies/past" className={k.btn}>Régi ügyfelek</Link>}
      />

      <section className={s.section} aria-labelledby="ma-leads">
        <h2 id="ma-leads" className={s.h2}>Hívandó leadek{leads.length > 0 && <span className={s.count}>{leads.length + moreLeads}</span>}</h2>
        {leads.length === 0 ? (
          <div className={s.empty}>
            <span>Egy lead sem vár hívásra.</span>
            <Link href="/companies/past" className={s.link}>Hívj fel egy régi ügyfelet</Link>
          </div>
        ) : (
          <ul className={s.list}>
            {leads.map((l, i) => (
              <CallRow key={l.id} lead={l} primary={i === 0} step={l.nextAction} due={l.nextDue && dueLabel(l.nextDue, now)} />
            ))}
          </ul>
        )}
        {moreLeads > 0 && <Link href="/leads?view=queue" className={s.link}>További {moreLeads} lead a listában</Link>}
        {undated > 0 && <Link href="/leads?view=queue" className={s.link}>{undated} leadnél nincs határidő</Link>}
        {/* PROPOSAL copy */}
        {undatedParked > 0 && <Link href="/leads?view=recall&owner=all" className={s.link}>{undatedParked} félretett leadnél nincs dátum</Link>}
      </section>

      <section className={s.section} aria-labelledby="ma-callbacks">
        <h2 id="ma-callbacks" className={s.h2}>Ütemezett hívások{callbacks.length > 0 && <span className={s.count}>{callbacks.length + moreCalls}</span>}</h2>
        {callbacks.length === 0 ? (
          <div className={s.empty}>Mára nincs több ütemezett hívás.</div>
        ) : (
          <ul className={s.list}>
            {callbacks.map((c, i) => (
              <CallRow key={c.taskId} lead={c.lead} href={c.href} primary={leads.length === 0 && i === 0} step={c.booked ? null : c.title} due={dueLabel(c.due, now)} />
            ))}
          </ul>
        )}
        {moreCalls > 0 && <Link href="/tasks" className={s.link}>További {moreCalls} késő hívás a feladatok között</Link>}
      </section>

      <ReplyChecks rows={checks} more={moreChecks} />

      <section className={s.section} aria-labelledby="ma-tasks">
        <h2 id="ma-tasks" className={s.h2}>Feladatok{taskTotal > 0 && <span className={s.count}>{taskTotal}</span>}</h2>
        {tasks.length === 0 ? (
          <div className={s.empty}>Mára nincs más feladatod.</div>
        ) : (
          <ul className={s.list}>
            {tasks.slice(0, TASKS_SHOWN).map((t) => {
              const due = dueLabel(t.due, now, true);
              return (
                <li key={t.id}>
                  <Link href={`/tasks/${t.id}`} className={s.task}>
                    <span className={s.taskMain}>
                      <span className={s.taskTitle}>{t.title}</span>
                      {t.context && <span className={s.muted}>{t.context}</span>}
                    </span>
                    <span className={s.due}><strong className={due.late ? s.late : undefined}>{due.text}</strong></span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        <Link href="/tasks" className={s.link}>{taskTotal > TASKS_SHOWN ? `Mind a ${taskTotal} feladat` : "Összes feladat"}</Link>
      </section>

      <nav className={s.foot} aria-label="További listák">
        <Link href="/leads" className={s.link}>Összes lead</Link>
        <Link href="/overview" className={s.link}>Áttekintés (a régi kezdőlap)</Link>
      </nav>
    </div>
  );
}
