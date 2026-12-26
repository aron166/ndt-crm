import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCrmUser } from "@/lib/actor";
import { getLeadStatuses } from "@/lib/leads/queries";
import { leadStatusLabel, type LeadStatusDef } from "@/lib/leads/statuses";
import { callOutcomeLabel } from "@/lib/leads/outcomes";
import { getWeeklyReport, lastDays, type WeeklyReport } from "@/lib/reports/weekly";
import { monthUsage } from "@/lib/assistant/cap";
import { formatMinutesEn } from "@/lib/leads/first-contact";
import { REPORT_UI, revenueLines } from "@/lib/reports/labels";
import { formatHUF } from "@/lib/utils";
import { en } from "@/lib/en";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import k from "@/components/astryx/page.module.css";
import s from "./weekly.module.css";
import { currentTenantId } from "@/lib/access/current";

/** A segment revenue line carries the Hungarian segment name in brackets. */
const revenueLabel = (label: string) => label.replace(/\((.+)\)$/, (_, seg: string) => `(${en(seg)})`);

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className={k.section}>
      <h3 className={k.h2}>{title}</h3>
      {children}
    </section>
  );
}

function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  if (rows.length === 0) return <p className={k.muted}>{REPORT_UI.empty}</p>;
  return (
    <div className={k.tableWrap}>
    <table className={k.table}>
      <thead>
        <tr>{head.map((h, i) => <th key={h} className={i === head.length - 1 ? s.right : undefined}>{h}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>{r.map((c, j) => <td key={j} className={j === r.length - 1 ? `${s.right} ${k.num}` : undefined}>{c}</td>)}</tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className={`${k.card} ${k.stat} ${s.stat}`}>
      <div className={k.statK}>{label}</div>
      <div className={k.statV}>{value}</div>
    </div>
  );
}

function Window({ title, r, statuses }: { title: string; r: WeeklyReport; statuses: LeadStatusDef[] }) {
  const t = r.tierA;
  return (
    <section className={s.window}>
      <h2 className={k.h2}>{title}</h2>

      <div className={s.stats}>
        <Stat label={REPORT_UI.leadsCreated} value={r.leadsTotal} />
        <Stat label={REPORT_UI.calls} value={r.callsTotal} />
        <Stat label={REPORT_UI.demosBooked} value={r.demos.booked} />
        <Stat label={REPORT_UI.demosHeld} value={r.demos.held} />
        <Stat label={`${REPORT_UI.tierA} ${REPORT_UI.median}`} value={t.medianMinutes === null ? "-" : formatMinutesEn(t.medianMinutes)} />
        <Stat label={`${REPORT_UI.tierA} ${REPORT_UI.p90}`} value={t.p90Minutes === null ? "-" : formatMinutesEn(t.p90Minutes)} />
      </div>

      <Panel title={REPORT_UI.bySourceTier}>
        <Table
          head={[REPORT_UI.source, REPORT_UI.tier, REPORT_UI.leadsCreated]}
          rows={r.leadsBySourceTier.map((x) => [x.source ?? REPORT_UI.unknown, x.tier ?? REPORT_UI.noTier, x.count])}
        />
      </Panel>

      <Panel title={REPORT_UI.tierA}>
        <Table
          head={[REPORT_UI.tierATotal, REPORT_UI.contacted, REPORT_UI.awaitingCall, REPORT_UI.withoutTask]}
          rows={t.total === 0 ? [] : [[t.total, t.contacted, t.awaitingCall, t.withoutTask]]}
        />
      </Panel>

      <Panel title={REPORT_UI.callOutcomes}>
        <Table head={[REPORT_UI.callOutcomes, REPORT_UI.count]} rows={r.callOutcomes.map((x) => [en(callOutcomeLabel(x.outcome)), x.count])} />
      </Panel>

      <Panel title={REPORT_UI.demos}>
        <Table
          head={[REPORT_UI.demosBooked, REPORT_UI.demosScheduled, REPORT_UI.demosHeld]}
          rows={[[r.demos.booked, r.demos.scheduled, r.demos.held]]}
        />
      </Panel>

      <Panel title={REPORT_UI.stageTransitions}>
        <Table
          head={[REPORT_UI.transition, REPORT_UI.count]}
          rows={r.stageTransitions.map((x) => [`${x.from ? en(leadStatusLabel(x.from, statuses)) : "-"} -> ${en(leadStatusLabel(x.to, statuses))}`, x.count])}
        />
      </Panel>

      <Panel title={REPORT_UI.revenue}>
        <Table
          head={[REPORT_UI.source, REPORT_UI.revenueWon, REPORT_UI.revenueWonValue, REPORT_UI.revenueConverted, REPORT_UI.revenueConvertedValue]}
          rows={revenueLines(r.revenue).map((x) => [revenueLabel(x.label), x.won, formatHUF(x.wonValue), x.converted, formatHUF(x.convertedValue)])}
        />
        {r.revenue.total.otherCurrency > 0 && <p className={k.muted}>{REPORT_UI.revenueOtherCurrency(r.revenue.total.otherCurrency)}</p>}
      </Panel>

      <Panel title={REPORT_UI.suppression}>
        <Table
          head={[REPORT_UI.suppressionAdded, REPORT_UI.suppressionCancelled]}
          rows={r.suppression.added + r.suppression.draftsCancelled === 0 ? [] : [[r.suppression.added, r.suppression.draftsCancelled]]}
        />
      </Panel>

      <Panel title={REPORT_UI.topCompanies}>
        <Table
          head={[REPORT_UI.topCompanies, REPORT_UI.touches]}
          rows={r.topCompanies.map((c) => [<Link key={c.companyId} href={`/companies/${c.companyId}`} className={k.link}>{c.name}</Link>, c.touches])}
        />
      </Panel>
    </section>
  );
}

export default async function WeeklyReportPage() {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) notFound();

  const [r7, r28, statuses, assistant] = await Promise.all([
    getWeeklyReport(tenantId, lastDays(7)),
    getWeeklyReport(tenantId, lastDays(28)),
    getLeadStatuses(tenantId),
    monthUsage(tenantId),
  ]);

  return (
    <>
      <PageHeader at="/reports/weekly" facts={REPORT_UI.assistantMonth(assistant.calls, assistant.tokens, assistant.costUsd)} />
      <Sheet pad>
      <div className={s.columns}>
        <Window title={REPORT_UI.last7} r={r7} statuses={statuses} />
        <Window title={REPORT_UI.last28} r={r28} statuses={statuses} />
      </div>
      </Sheet>
    </>
  );
}
