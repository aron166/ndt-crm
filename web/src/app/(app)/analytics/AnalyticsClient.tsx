"use client";

import { useState } from "react";
import { AreaChart } from "@/components/viz/AreaChart";
import k from "@/components/astryx/page.module.css";
import s from "./analytics.module.css";

interface RevenueMonth {
  month: string;
  total: number;
}

interface AnalyticsClientProps {
  revenueByMonth: RevenueMonth[];
  totalCompanies: number;
  totalPersons: number;
  neverContacted: number;
  openTasks: number;
  openDeals: number;
}

export function AnalyticsClient({
  revenueByMonth,
  totalCompanies,
  totalPersons,
  neverContacted,
  openTasks,
  openDeals,
}: AnalyticsClientProps) {
  const [activeSection, setActiveSection] = useState<"revenue" | "explorer">("revenue");

  const monthSeries = revenueByMonth.map((r) => r.total / 1_000_000);
  const monthLabels = revenueByMonth.map((r) => r.month.slice(2));

  const entityLinks: { label: string; href: string; count: string; accent?: string }[] = [
    { label: "All companies",                href: "/companies",                   count: totalCompanies.toLocaleString("en-GB") },
    { label: "Never contacted",       href: "/companies?never_contacted=1", count: neverContacted.toLocaleString("en-GB"), accent: "var(--ui-text-muted)" },
    { label: "All people",            href: "/persons",                     count: totalPersons.toLocaleString("en-GB") },
    { label: "Open tasks",         href: "/tasks?status=open",           count: openTasks > 0 ? openTasks.toLocaleString("en-GB") : "-" },
    { label: "Active jobs",             href: "/deals",                       count: openDeals > 0 ? openDeals.toLocaleString("en-GB") : "-" },
    { label: "All invoices",            href: "/analytics/invoices",          count: "→", accent: "var(--ui-text-muted)" },
  ];

  return (
    <div className="space-y-6">
      <div className={k.seg}>
        <button
          type="button"
          aria-pressed={activeSection === "revenue"}
          className={`${k.segItem} ${s.segBtn} ${activeSection === "revenue" ? k.segItemOn : ""}`}
          onClick={() => setActiveSection("revenue")}
        >
          Revenue · 24 months
        </button>
        <button
          type="button"
          aria-pressed={activeSection === "explorer"}
          className={`${k.segItem} ${s.segBtn} ${activeSection === "explorer" ? k.segItemOn : ""}`}
          onClick={() => setActiveSection("explorer")}
        >
          Browse data
        </button>
      </div>

      {activeSection === "revenue" && (
        <section className={k.section}>
          <div className={s.head}>
            <h2 className={k.h2}>Monthly revenue · last 24 months (M HUF)</h2>
            {monthSeries.length > 0 && (
              <span className={k.num} style={{ fontSize: 14, color: "var(--ui-text)" }}>
                {monthSeries.reduce((sum, v) => sum + v, 0).toFixed(1)}M total
              </span>
            )}
          </div>
          {monthSeries.length >= 2 ? (
            <>
              <AreaChart data={monthSeries} height={180} color="var(--ui-chart-1)" />
              <div className={s.years}>
                {revenueByMonth.map((r, i) => (
                  <div key={i} style={{ textAlign: "center", flexShrink: 0, minWidth: 36 }}>
                    <div className={k.num} style={{ fontSize: 14, color: r.total > 0 ? "var(--ui-text)" : "var(--ui-text-muted)" }}>
                      {r.total > 0 ? (r.total / 1_000_000).toFixed(0) : "-"}
                    </div>
                    <div className={s.axis}>{monthLabels[i]}</div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className={`${k.empty} ${s.center}`}>
              No invoice data for the last 24 months.
            </p>
          )}
        </section>
      )}

      {activeSection === "explorer" && (
        <section className={k.section}>
          <h2 className={k.h2}>Browse data</h2>
          <div className={s.links}>
            {entityLinks.map(({ label, href, count, accent }) => (
              <a key={label} href={href} className={s.linkTile}>
                <span>{label}</span>
                <span className={k.num} style={{ fontSize: 14, color: accent ?? "var(--ui-mark)" }}>{count}</span>
              </a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
