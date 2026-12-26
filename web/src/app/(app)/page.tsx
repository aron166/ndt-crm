import Link from "next/link";
import { getActor } from "@/lib/actor";
import { standings } from "@/lib/opportunities/standing";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { CallLine, NextCall, type CallItem } from "./_today/NextCall";
import { ReplyChecks } from "./_today/ReplyChecks";
import { getToday } from "./_today/queries";
import { callOrder, dueLabel } from "./_today/today";
import s from "./_today/today.module.css";
import { en } from "@/lib/en";
import { currentTenantId } from "@/lib/access/current";

const TASKS_SHOWN = 10;

/** Today: one call at a time. The next one is large, the rest wait beside it. */
export default async function TodayPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const tenantId = await currentTenantId();
  const now = new Date();
  const { userId } = await getActor(tenantId);
  const today = await getToday(userId, now, (await searchParams).checks === "all");
  const { leads, callbacks, tasks, taskTotal, everyone, undated, undatedParked, moreLeads, moreCalls, checks, moreChecks, jobs } = today;

  const date = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Budapest", month: "long", day: "numeric", weekday: "long",
  }).format(now);
  const [first, ...rest] = callOrder(leads, callbacks, now).map((c): CallItem => "taskId" in c
    ? { key: `c${c.taskId}`, lead: c.lead, href: c.href, step: c.booked ? null : en(c.title), due: dueLabel(c.due, now) }
    : { key: `l${c.id}`, lead: c, href: `/leads/${c.id}?from=ma`, step: en(c.nextAction), due: c.nextDue && dueLabel(c.nextDue, now) });
  // A callback without a lead has no stage.
  const next = first && { ...first, kind: first.lead.status == null ? null : (await standings(tenantId, [{ id: first.lead.id, status: first.lead.status, outcome: "open" }])).get(first.lead.id)?.kind };
  const restLeads = rest.filter((i) => i.key.startsWith("l"));
  const restBooked = rest.filter((i) => i.key.startsWith("c"));
  const more = [
    moreLeads > 0 && { href: "/leads?view=queue", text: `${moreLeads} more ${moreLeads === 1 ? "opportunity" : "opportunities"} in the list` },
    moreCalls > 0 && { href: "/tasks", text: `${moreCalls} more late ${moreCalls === 1 ? "call" : "calls"} in tasks` },
    undated > 0 && { href: "/leads?view=queue", text: `${undated} ${undated === 1 ? "opportunity has" : "opportunities have"} no due date` },
    undatedParked > 0 && { href: "/leads?view=recall&owner=all", text: `${undatedParked} paused ${undatedParked === 1 ? "opportunity has" : "opportunities have"} no date` },
  ].filter((m) => m !== false);

  return (
    <>
      <RefreshOnFocus />
      <PageHeader at="/" facts={date} />
      <Sheet pad>
      <div className={s.page}>
      {everyone && next && <p className={s.muted}>No opportunity is assigned to you, so you see everyone's.</p>}
      
      <div className={s.day}>
        {next ? <NextCall key={next.key} item={next} /> : (
          <div className={s.clear}>
            <h2 className={s.nextName}>No more calls today</h2>
            <Link href="/companies/past" className={s.clearLink}>Call a past customer</Link>
          </div>
        )}
        <div className={s.after}>
          {restLeads.length > 0 && (
            <section aria-labelledby="ma-leads">
              <h2 id="ma-leads" className={s.h2}>Next up <span className={s.count}>{restLeads.length + moreLeads}</span></h2>
              <ul className={s.list}>{restLeads.map((i) => <CallLine key={i.key} item={i} />)}</ul>
            </section>
          )}
          {restBooked.length > 0 && (
            <section aria-labelledby="ma-callbacks">
              <h2 id="ma-callbacks" className={s.h2}>Scheduled calls <span className={s.count}>{restBooked.length + moreCalls}</span></h2>
              <ul className={s.list}>{restBooked.map((i) => <CallLine key={i.key} item={i} />)}</ul>
            </section>
          )}
          {next && rest.length === 0 && <p className={s.muted}>This is the last call for today.</p>}
          {more.length > 0 && <div className={s.links}>{more.map((m) => <Link key={m.text} href={m.href} className={s.link}>{m.text}</Link>)}</div>}
        </div>
      </div>

      {jobs.length > 0 && (
        <section className={s.section} aria-labelledby="ma-jobs">
          <h2 id="ma-jobs" className={s.h2}>Jobs <span className={s.count}>{jobs.length}</span></h2>
          <ul className={s.list}>
            {jobs.map((w) => {
              const due = dueLabel(w.due!, now);
              return (
                <li key={w.id}>
                  <Link href={`/work/${w.id}`} className={s.task}>
                    <span className={s.taskMain}>
                      <span className={s.taskTitle}>{w.customer}</span>
                      <span className={s.muted}>{w.step}, {w.title}</span>
                    </span>
                    <strong className={due.late ? s.late : undefined}>{due.text}</strong>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className={checks.length > 0 && tasks.length > 0 ? s.lower : undefined}>
        <ReplyChecks rows={checks} more={moreChecks} />
        {tasks.length > 0 && (
          <section className={s.section} aria-labelledby="ma-tasks">
            <h2 id="ma-tasks" className={s.h2}>Tasks <span className={s.count}>{taskTotal}</span></h2>
            <ul className={s.list}>
              {tasks.slice(0, TASKS_SHOWN).map((t) => {
                const due = dueLabel(t.due, now, true);
                return (
                  <li key={t.id}>
                    <Link href={t.href} className={s.task}>
                      <span className={s.taskMain}>
                        <span className={s.taskTitle}>{en(t.title)}</span>
                        {t.context && <span className={s.muted}>{en(t.context)}</span>}
                      </span>
                      <strong className={due.late ? s.late : undefined}>{due.text}</strong>
                    </Link>
                  </li>
                );
              })}
            </ul>
            {taskTotal > TASKS_SHOWN && <Link href="/tasks" className={s.link}>All {taskTotal} tasks</Link>}
          </section>
        )}
      </div>
      </div>
      </Sheet>
    </>
  );
}
