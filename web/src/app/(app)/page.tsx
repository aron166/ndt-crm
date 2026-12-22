import Link from "next/link";
import { getActor } from "@/lib/actor";
import { getLeadStatuses } from "@/lib/leads/queries";
import { leadStatusLabel } from "@/lib/leads/statuses";
import { PageHeader } from "@/components/astryx/PageHeader";
import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { CallLine, NextCall, type CallItem } from "./_today/NextCall";
import { ReplyChecks } from "./_today/ReplyChecks";
import { getToday } from "./_today/queries";
import { callOrder, dueLabel } from "./_today/today";
import s from "./_today/today.module.css";

const TENANT_ID = 1;
const TASKS_SHOWN = 10;

/** Ma: one call at a time. The next one is large, the rest wait beside it. All copy is PROPOSAL. */
export default async function TodayPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const now = new Date();
  const { userId } = await getActor(TENANT_ID);
  const [today, statuses] = await Promise.all([getToday(userId, now, (await searchParams).checks === "all"), getLeadStatuses(TENANT_ID)]);
  const { leads, callbacks, tasks, taskTotal, everyone, undated, undatedParked, moreLeads, moreCalls, checks, moreChecks } = today;

  const date = new Intl.DateTimeFormat("hu-HU", {
    timeZone: "Europe/Budapest", month: "long", day: "numeric", weekday: "long",
  }).format(now);
  const stage = (key: string | null) => (key ? leadStatusLabel(key, statuses) : null);
  const [next, ...rest] = callOrder(leads, callbacks, now).map((c): CallItem => "taskId" in c
    ? { key: `c${c.taskId}`, lead: c.lead, href: c.href, step: c.booked ? null : c.title, due: dueLabel(c.due, now), stage: stage(c.lead.status) }
    : { key: `l${c.id}`, lead: c, href: `/leads/${c.id}?from=ma`, step: c.nextAction, due: c.nextDue && dueLabel(c.nextDue, now), stage: stage(c.status) });
  const restLeads = rest.filter((i) => i.key.startsWith("l"));
  const restBooked = rest.filter((i) => i.key.startsWith("c"));
  const more = [
    moreLeads > 0 && { href: "/leads?view=queue", text: `További ${moreLeads} lead a listában` },
    moreCalls > 0 && { href: "/tasks", text: `További ${moreCalls} késő hívás a feladatok között` },
    undated > 0 && { href: "/leads?view=queue", text: `${undated} leadnél nincs határidő` },
    undatedParked > 0 && { href: "/leads?view=recall&owner=all", text: `${undatedParked} félretett leadnél nincs dátum` },
  ].filter((m) => m !== false);

  return (
    <div className={s.page}>
      <RefreshOnFocus />
      <PageHeader tab title="Hívások" eyebrow={date} help={everyone && next ? "Nincs hozzád rendelt lead, ezért mindenkiét látod." : undefined} />

      <div className={s.day}>
        {next ? <NextCall key={next.key} item={next} /> : (
          <div className={s.clear}>
            <h2 className={s.nextName}>Mára nincs több hívás</h2>
            <Link href="/companies/past" className={s.clearLink}>Hívj fel egy régi ügyfelet</Link>
          </div>
        )}
        <div className={s.after}>
          {restLeads.length > 0 && (
            <section aria-labelledby="ma-leads">
              <h2 id="ma-leads" className={s.h2}>Utána <span className={s.count}>{restLeads.length + moreLeads}</span></h2>
              <ul className={s.list}>{restLeads.map((i) => <CallLine key={i.key} item={i} />)}</ul>
            </section>
          )}
          {restBooked.length > 0 && (
            <section aria-labelledby="ma-callbacks">
              <h2 id="ma-callbacks" className={s.h2}>Ütemezett hívások <span className={s.count}>{restBooked.length + moreCalls}</span></h2>
              <ul className={s.list}>{restBooked.map((i) => <CallLine key={i.key} item={i} />)}</ul>
            </section>
          )}
          {next && rest.length === 0 && <p className={s.muted}>Ez az utolsó hívás mára.</p>}
          {more.length > 0 && <div className={s.links}>{more.map((m) => <Link key={m.text} href={m.href} className={s.link}>{m.text}</Link>)}</div>}
        </div>
      </div>

      <div className={checks.length > 0 && tasks.length > 0 ? s.lower : undefined}>
        <ReplyChecks rows={checks} more={moreChecks} />
        {tasks.length > 0 && (
          <section className={s.section} aria-labelledby="ma-tasks">
            <h2 id="ma-tasks" className={s.h2}>Feladatok <span className={s.count}>{taskTotal}</span></h2>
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
                      <strong className={due.late ? s.late : undefined}>{due.text}</strong>
                    </Link>
                  </li>
                );
              })}
            </ul>
            {taskTotal > TASKS_SHOWN && <Link href="/tasks" className={s.link}>Mind a {taskTotal} feladat</Link>}
          </section>
        )}
      </div>
    </div>
  );
}
