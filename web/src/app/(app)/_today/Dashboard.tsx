import Link from "next/link";
import { Band } from "@/components/frame/Band";
import { Columns } from "@/components/frame/Columns";
import { PageHeader } from "@/components/frame/PageHeader";
import { Section } from "@/components/frame/Section";
import { Sheet } from "@/components/frame/Sheet";
import { CreateLeadButton } from "../leads/CreateLeadButton";
import { AddTask } from "./AddTask";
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
import s from "./dashboard.module.css";

/** From a 1440 window up the pipeline is as wide as the side column: one line runs down through both. */
const BAND_COLS = "clamp(310px, 30cqi, 360px) minmax(0, 1fr) clamp(256px, 47cqi - 164px, 400px)";
const OFFERS_SHOWN = 6, OFFERS = "/quotes?status=sent";
const SIDE = 400;
const today = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", weekday: "long", day: "numeric", month: "long" });
const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** The first page of the day: whom to call, what is late, what comes in. `all`: the group whose every row is shown. */
export function Dashboard({ d, all }: { d: DashboardData; all?: string }) {
  const { needs, cut } = d;
  const callCount = needs.calls.length + cut.leads + cut.calls;
  const calls: More[] = [
    ...(cut.leads > 0 ? [{ href: "/leads?show=today", text: n(cut.leads, "more late opportunity", "more late opportunities") }] : []),
    ...(cut.calls > 0 ? [{ href: "/tasks", text: n(cut.calls, "more late call in tasks", "more late calls in tasks") }] : []),
    ...(d.undated > 0 ? [{ href: "/leads", text: `${d.undated} without a date` }] : []),
    ...(d.undatedParked > 0 ? [{ href: "/leads?view=recall&owner=all", text: `${d.undatedParked} paused without a date` }] : []),
  ];
  const quiet = d.total === 0, shown = (id: "calls" | "booked" | "also") => shownOf(needs[id], all === id).rows.length;
  const plan = planOf({ groups: [shown("calls"), shown("booked"), shown("also")], checks: d.checks.length, offers: Math.min(d.waiting.length, OFFERS_SHOWN), events: d.lately.length });
  const coming = <Section title="Coming days"><ComingDays days={d.coming} /></Section>;
  const offers = d.waiting.length > 0 && (
    <Section title="Offers waiting for an answer" count={d.waiting.length} link={{ href: OFFERS, label: "All offers" }}>
      <Waiting offers={d.waiting.slice(0, OFFERS_SHOWN)} wide={plan === "offers"} />
      {d.waiting.length > OFFERS_SHOWN && <Link href={OFFERS} className="btn-text">{d.waiting.length - OFFERS_SHOWN} more</Link>}
    </Section>
  );
  return (
    <>
      <PageHeader at="/" facts={<Facts d={d} />} quiet={<AddTask />} main={<CreateLeadButton />} />
      <Sheet>
        <div className={s.band} data-roomy={plan !== "beside" || undefined}><Band label="At a glance" cols={BAND_COLS}>
          <NextCall next={needs.next} booked={needs.booked} coming={d.coming} fresh={d.fresh} />
          <MoneyMonths m={d.money} />
          <PipelineSum {...d.pipeline} />
        </Band></div>
        {d.fresh ? <FirstSteps /> : (
          <Columns label="Coming up" sideWidth={SIDE} side={
            <>
              {plan !== "days" && coming}
              {plan !== "offers" && offers}
              {d.lately.length > 0 && <Section title="Lately"><Lately events={d.lately} now={d.now} /></Section>}
            </>
          }>
            {!quiet && <p className={s.whose}><Whose d={d} /></p>}
            {quiet && <p className={s.clear}>Nothing is due today.</p>}
            <NeedList id="calls" title={d.everyone ? "Everyone's calls" : "More calls"} rows={needs.calls} count={callCount} all={all === "calls"} more={calls}
              link={d.everyoneDue != null ? { href: "/leads?show=today", label: `Everyone's: ${d.everyoneDue}` } : undefined} />
            <NeedList id="booked" title="Booked today" rows={needs.booked} count={needs.booked.length} all={all === "booked"} />
            <NeedList id="also" title="Also due" rows={needs.also} count={needs.also.length + cut.tasks} all={all === "also"} more={cut.tasks > 0 ? [{ href: "/tasks", text: n(cut.tasks, "more late task", "more late tasks") }] : []} />
            <ReplyChecks rows={d.checks} more={d.moreChecks} />
            {plan === "days" ? coming : plan === "offers" && offers}
          </Columns>
        )}
      </Sheet>
    </>
  );
}

function Facts({ d }: { d: DashboardData }) {
  return (
    <>
      <span>{today.format(d.now)}</span>
      {!d.fresh && <span className={s.day}><Whose d={d} /></span>}
    </>
  );
}

/** Whose day it is: the person's own and nobody's, or everyone's. */
const Whose = ({ d }: { d: DashboardData }) => <>{d.everyone ? "Everyone's day" : "Your day"}: {d.total === 0 ? "nothing due" : <>{d.total} due{d.late > 0 && <>, <strong>{d.late} late</strong></>}</>}</>;
