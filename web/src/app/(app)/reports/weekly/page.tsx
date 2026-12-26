import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCrmUser } from "@/lib/actor";
import { currentTenantId } from "@/lib/access/current";
import { monthUsage } from "@/lib/assistant/cap";
import { SEGMENTS } from "@/lib/campaigns/email-preview";
import { en } from "@/lib/en";
import { callOutcomeLabel } from "@/lib/leads/outcomes";
import { getLeadStatuses } from "@/lib/leads/queries";
import { sourceLabel } from "@/lib/leads/sources";
import { leadStatusLabel } from "@/lib/leads/statuses";
import { compareReports, moneyBy, windowBefore } from "@/lib/reports/compare";
import { REPORT_UI, revenueNote } from "@/lib/reports/labels";
import { getWeeklyReport, lastDays } from "@/lib/reports/weekly";
import { Columns } from "@/components/frame/Columns";
import { Fact } from "@/components/frame/Fact";
import { Facts } from "@/components/frame/Facts";
import { FilterRow } from "@/components/frame/FilterRow";
import { PageHeader } from "@/components/frame/PageHeader";
import { Section } from "@/components/frame/Section";
import { Sheet } from "@/components/frame/Sheet";
import f from "@/components/frame/form.module.css";
import { CompareTable } from "./CompareTable";
import { MoneyBy } from "./MoneyBy";
import { WonBand } from "./WonBand";

export const metadata = { title: "Report" };

const VIEWS = [
  { key: "7", label: "7 days", href: "/reports/weekly" },
  { key: "28", label: "28 days", href: "/reports/weekly?days=28" },
];

export default async function WeeklyReportPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) notFound();

  const days = (await searchParams).days === "28" ? 28 : 7;
  const window = lastDays(days);
  const [now, before, statuses, assistant] = await Promise.all([
    getWeeklyReport(tenantId, window),
    getWeeklyReport(tenantId, windowBefore(window)),
    getLeadStatuses(tenantId),
    monthUsage(tenantId),
  ]);
  const source = (key: string | null) => sourceLabel(key, null);
  const groups = compareReports(now, before, { source, outcome: (key) => en(callOutcomeLabel(key)) ?? key, stage: (key) => en(leadStatusLabel(key, statuses)) ?? key });
  const foreign = revenueNote(now.revenue);

  return (
    <>
      <PageHeader at="/reports/weekly" />
      <Sheet>
        <WonBand now={now} before={before} days={days} />
        <FilterRow label="Period" views={VIEWS} current={String(days)} />
        <Columns label="Lists" side={<>
          <Section title={REPORT_UI.topCompanies}>
            {now.topCompanies.length === 0 ? <p className={f.hint}>Nobody was called or written to.</p> : (
              <ul className={f.lines}>
                {now.topCompanies.map((c) => <li key={c.companyId} className={f.line}><span><Link href={`/companies/${c.companyId}`} className={f.link}>{c.name}</Link></span><span className={f.num}>{c.touches}</span></li>)}
              </ul>
            )}
          </Section>
          <MoneyBy lines={moneyBy(now.revenue, { source, segment: (key) => (key in SEGMENTS ? en(SEGMENTS[key as keyof typeof SEGMENTS]) ?? key : key) })} />
          <Section title="Assistant this month">
            <Facts>
              <Fact label="Calls">{assistant.calls.toLocaleString("en-GB")}</Fact>
              <Fact label="Tokens">{assistant.tokens.toLocaleString("en-GB")}</Fact>
              <Fact label="Cost">about ${assistant.costUsd.toFixed(2)}</Fact>
            </Facts>
          </Section>
        </>}>
          <CompareTable groups={groups} days={days} />
          {foreign && <p className={f.hint}>{foreign}</p>}
        </Columns>
      </Sheet>
    </>
  );
}
