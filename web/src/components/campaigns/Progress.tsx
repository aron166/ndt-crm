"use client";

import { useState } from "react";
import { Section } from "@/components/frame/Section";
import { Table, type Col } from "@/components/frame/Table";
import f from "@/components/frame/form.module.css";
import q from "./quick-view.module.css";
import v from "@/components/frame/views.module.css";
import type { CampaignStatsV2, Revenue } from "@/lib/campaigns/analytics";
import { en } from "@/lib/en";
import { REPORT_UI, revenueLines, revenueNote, type RevenueLine } from "@/lib/reports/labels";
import { formatHUF } from "@/lib/utils";

const VIEWS = [{ key: "step", label: "By step" }, { key: "day", label: "By day" }, { key: "revenue", label: "Revenue" }] as const;
type Part = { label: string; touched: number; replied: number; promoted: number };

const PARTS: Col<Part>[] = [
  { key: "touched", label: "Touched", width: 100, num: true, cell: (r) => r.touched },
  { key: "replied", label: "Replied", width: 100, num: true, cell: (r) => r.replied },
  { key: "promoted", label: "Became a sale", width: 130, num: true, cell: (r) => r.promoted },
];
const MONEY: Col<RevenueLine>[] = [
  { key: "won", label: REPORT_UI.revenueWon, width: 70, num: true, drop: 3, cell: (r) => r.won },
  { key: "wonValue", label: REPORT_UI.revenueWonValue, width: 130, num: true, phone: "value", cell: (r) => formatHUF(r.wonValue) },
  { key: "converted", label: REPORT_UI.revenueConverted, width: 110, num: true, drop: 3, cell: (r) => r.converted },
  { key: "convertedValue", label: REPORT_UI.revenueConvertedValue, width: 130, num: true, drop: 3, cell: (r) => formatHUF(r.convertedValue) },
];
const phone = (r: Part) => `${r.touched} touched, ${r.replied} replied, ${r.promoted} became a sale`;

/** How far a started campaign got: its total, then by step or by day, or the money it brought. */
export function Progress({ stats, revenue }: { stats: CampaignStatsV2; revenue?: Revenue }) {
  const [view, setView] = useState<(typeof VIEWS)[number]["key"]>("step");
  const total: Part = { label: "Total", touched: stats.touched, replied: stats.replied, promoted: stats.promoted };
  const parts: Part[] = view === "step"
    ? stats.byStep.map((x) => ({ label: `Step ${x.step}`, touched: x.touched, replied: x.replied, promoted: x.promoted }))
    : stats.byDay.map((x) => ({ label: x.day, touched: x.touches, replied: x.replies, promoted: x.promoted }));
  const lines = revenue ? revenueLines(revenue) : [], note = revenue && lines.length > 0 ? revenueNote(revenue) : null;
  return (
    <Section title="Progress" count={<span className={q.counts}>{stats.audience} members, {stats.booked} booked</span>} action={
      <span className={v.views} role="group" aria-label="Breakdown">
        {VIEWS.map((x) => <button key={x.key} type="button" aria-pressed={view === x.key} onClick={() => setView(x.key)} className={v.view}>{x.label}</button>)}
      </span>
    }>
      {view !== "revenue" ? (
        <div className={f.flush}><Table label="Progress" rows={[total, ...parts]} cols={PARTS} rowKey={(r) => r.label} nameLabel={view === "step" ? "Step" : "Day"} name={(r) => r.label} phone={phone} /></div>
      ) : lines.length === 0 ? <p className={f.hint}>{REPORT_UI.revenueNone}</p> : (
        <>
          <div className={f.flush}><Table label="Revenue" rows={lines} cols={MONEY} rowKey={(r) => r.label} nameLabel="Where from" name={(r) => r.label.replace(/\((.+)\)$/, (_, seg: string) => `(${en(seg)})`)} /></div>
          {note && <p className={f.hint}>{note}</p>}
        </>
      )}
    </Section>
  );
}
