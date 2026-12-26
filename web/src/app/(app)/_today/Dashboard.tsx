import { Band } from "@/components/frame/Band";
import { Columns } from "@/components/frame/Columns";
import { PageHeader } from "@/components/frame/PageHeader";
import { Section } from "@/components/frame/Section";
import { Sheet } from "@/components/frame/Sheet";
import Link from "next/link";
import { AddNew } from "./AddNew";
import { ComingDays } from "./ComingDays";
import type { DashboardData } from "./load";
import { FirstSteps } from "./FirstSteps";
import { Lately } from "./Lately";
import { MoneyMonths } from "./MoneyMonths";
import { NeedList, type More } from "./NeedList";
import { NextCall } from "./NextCall";
import { shownOf } from "./needs";
import { planOf } from "./plan";
import { PipelineSum } from "./PipelineSum";
import { ReplyChecks } from "./ReplyChecks";
import { Waiting } from "./Waiting";
import { Week } from "./Week";
import { WhoSwitch } from "./WhoSwitch";
import s from "./dashboard.module.css";

/** From a 1440 window up the pipeline is as wide as the side column: one line runs down through both. */
const BAND_COLS = "clamp(310px, 30cqi, 360px) minmax(0, 1fr) clamp(256px, 47cqi - 164px, 400px)";
const OFFERS_SHOWN = 6, OFFERS = "/quotes?status=sent", LATELY_BESIDE = 5;
const SIDE = 400;
const today = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", weekday: "long", day: "numeric", month: "long" });
const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** The first page of the day: whom to call, what is late, what comes in. `all`: the group whose every row is shown. */
export function Dashboard({ d, all }: { d: DashboardData; all?: string }) {
  const { needs, cut } = d;
  const calls: More[] = [
    ...(cut.leads > 0 ? [{ href: "/leads?show=today", text: n(cut.leads, "more late opportunity", "more late opportunities") }] : []),
    ...(cut.calls > 0 ? [{ href: "/tasks", text: n(cut.calls, "more late call in tasks", "more late calls in tasks") }] : []),
    ...(d.undated > 0 ? [{ href: "/leads", text: `${d.undated} without a date` }] : []),
    ...(d.undatedParked > 0 ? [{ href: "/leads?show=paused", text: `${d.undatedParked} paused without a date` }] : []),
  ];
  const group = (id: "calls" | "old" | "booked" | "also") => ({ id, rows: needs[id], all: all === id, allHref: `/?who=${d.who}&all=${id}#${id}`, backlog: id === "old" });
  const shown = (["calls", "old", "booked", "also"] as const).map((id) => shownOf(needs[id], all === id, id === "old").rows.length);
  const offers = Math.min(d.waiting.length, OFFERS_SHOWN), week = planOf({ groups: shown, checks: d.checks.length, side: offers + d.lately.length }) === "week";
  return (
    <>
      <PageHeader at="/" facts={d.fresh ? undefined : <><span className={s.date}>{today.format(d.now)}</span><Day d={d} /></>} main={<AddNew />} />
      <Sheet>
        <div className={s.band}><Band label="At a glance" cols={BAND_COLS}>
          <NextCall next={needs.next} booked={needs.booked} coming={d.coming} fresh={d.fresh} />
          <MoneyMonths m={d.money} />
          <PipelineSum {...d.pipeline} />
        </Band></div>
        {d.fresh ? <FirstSteps /> : (
          <Columns label="Coming up" sideWidth={SIDE} side={
            <>
              {!week && <Section title="Coming days"><ComingDays days={d.coming} /></Section>}
              {d.waiting.length > 0 && (
                <Section title="Offers waiting, net" count={d.waiting.length} link={{ href: OFFERS, label: "All offers" }}>
                  <Waiting offers={d.waiting.slice(0, OFFERS_SHOWN)} />
                  {d.waiting.length > OFFERS_SHOWN && <Link href={OFFERS} className="btn-text">{d.waiting.length - OFFERS_SHOWN} more</Link>}
                </Section>
              )}
              {d.lately.length > 0 && <Section title="Lately" count={<span className={s.net}>net</span>}><Lately events={week ? d.lately : d.lately.slice(0, LATELY_BESIDE)} now={d.now} /></Section>}
            </>
          }>
            <div className={s.main}>
              <div className={s.whose}><Day d={d} /></div>
              {d.total === 0 && <p className={s.clear}>Nothing is due today.</p>}
              <NeedList {...group("calls")} title={needs.next ? "More calls" : "Calls"} count={needs.calls.length + cut.leads + cut.calls} more={calls} />
              <NeedList {...group("old")} title="Late for more than a week" count={needs.old.length} />
              <NeedList {...group("booked")} title="Booked today" count={needs.booked.length} />
              <NeedList {...group("also")} title="Also due" count={needs.also.length + cut.tasks} more={cut.tasks > 0 ? [{ href: "/tasks", text: n(cut.tasks, "more late task", "more late tasks") }] : []} />
              <ReplyChecks rows={d.checks} more={d.moreChecks} allHref={`/?who=${d.who}&checks=all#checks`} />
              {week && <section className={s.week} aria-labelledby="week"><h2 id="week">Coming days</h2><Week days={d.coming} /></section>}
            </div>
          </Columns>
        )}
      </Sheet>
    </>
  );
}

/** What is due and late, and the switch between one's own day and everyone's. */
function Day({ d }: { d: DashboardData }) {
  return (
    <>
      <span className={s.day}>{d.who === "all" ? "Everyone" : "Your day"}: {d.total === 0 ? "nothing due" : <>{d.total} due{d.late > 0 && <>, <strong>{d.late} late</strong></>}</>}</span>
      <WhoSwitch who={d.who} />
    </>
  );
}
