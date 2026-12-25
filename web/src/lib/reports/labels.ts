import { formatMinutes } from "@/lib/leads/first-contact";
import { SEGMENTS } from "@/lib/campaigns/email-preview";
import type { Revenue, RevenueCell } from "@/lib/campaigns/analytics";

// Weekly report copy. REPORT_UI is the screen; REPORT_UI_HU is what the Monday
// email says and stays Hungarian. No emojis, no dash glyphs (portfolio style law).
export const REPORT_UI = {
  revenue: "Revenue: won leads and leads turned into jobs",
  revenueTotal: "Total",
  revenueWon: "Won",
  revenueWonValue: "Won value",
  revenueConverted: "Became job",
  revenueConvertedValue: "Job value",
  revenueNone: "No lead has become a job in this period.",
  revenueOtherCurrency: (n: number) => `Jobs in another currency, not in the sums: ${n}.`,
  revenueSegment: "Segment",
  revenueChannel: "Channel",
  revenueSource: "Source",
  revenueCampaign: "Campaign",
  assistantMonth: (calls: number, tokens: number, usd: number) =>
    `Assistant (month): calls ${calls}, tokens ${tokens.toLocaleString("en-GB")}, about $${usd.toFixed(2)}`,
  title: "Weekly sales report",
  last7: "Last 7 days",
  last28: "Last 28 days",
  leadsCreated: "New leads",
  bySourceTier: "By source and tier",
  source: "Source",
  tier: "Tier",
  unknown: "unknown",
  noTier: "no tier",
  tierA: "Tier A leads: time to first call",
  tierATotal: "Tier A leads",
  median: "Median",
  p90: "90th percentile",
  contacted: "Called",
  awaitingCall: "Waiting for a call",
  withoutTask: "No call task",
  callOutcomes: "Call outcomes",
  calls: "Calls",
  demosBooked: "Demos booked",
  demosScheduled: "Demos scheduled",
  demosHeld: "Demos held",
  stageTransitions: "Lead stage changes",
  suppression: "Suppression list",
  suppressionAdded: "New suppressions",
  suppressionCancelled: "Drafts cancelled by suppression",
  topCompanies: "Most touched companies",
  touches: "Touches",
  demos: "Demos",
  transition: "Change",
  count: "Count",
  empty: "No data in this period.",
};

type ReportUi = { [K in keyof typeof REPORT_UI]: (typeof REPORT_UI)[K] extends string ? string : (typeof REPORT_UI)[K] };

export const REPORT_UI_HU: ReportUi = {
  revenue: "Bevétel: nyert és deallé vált leadek",
  revenueTotal: "Összesen",
  revenueWon: "Nyert",
  revenueWonValue: "Nyert érték",
  revenueConverted: "Deal lett",
  revenueConvertedValue: "Deal érték",
  revenueNone: "Még nincs deallé vált lead ebben az időszakban.",
  revenueOtherCurrency: (n: number) => `${n} deal más pénznemben: nincs az összegekben.`,
  revenueSegment: "Szegmens",
  revenueChannel: "Csatorna",
  revenueSource: "Forrás",
  revenueCampaign: "Kampány",
  assistantMonth: (calls: number, tokens: number, usd: number) =>
    `Asszisztens (hónap): ${calls} hívás, ${tokens.toLocaleString("hu-HU")} token, kb. $${usd.toFixed(2)}`,
  title: "Heti értékesítési riport",
  last7: "Utolsó 7 nap",
  last28: "Utolsó 28 nap",
  leadsCreated: "Új leadek",
  bySourceTier: "Forrás és tier szerint",
  source: "Forrás",
  tier: "Tier",
  unknown: "ismeretlen",
  noTier: "nincs tier",
  tierA: "A tier leadek: első hívásig eltelt idő",
  tierATotal: "A tier lead",
  median: "Medián",
  p90: "90. percentilis",
  contacted: "Felhívva",
  awaitingCall: "Hívásra vár",
  withoutTask: "Nincs hívás feladat",
  callOutcomes: "Hívás eredmények",
  calls: "Hívás",
  demosBooked: "Foglalt demó",
  demosScheduled: "Ütemezett demó",
  demosHeld: "Megtartott demó",
  stageTransitions: "Lead fázisváltások",
  suppression: "Tiltólista",
  suppressionAdded: "Új tiltás",
  suppressionCancelled: "Tiltás miatt törölt piszkozat",
  topCompanies: "Legtöbbet érintett cégek",
  touches: "Érintés",
  demos: "Demók",
  transition: "Váltás",
  count: "Darab",
  empty: "Nincs adat ebben az időszakban.",
};

/** null -> "-", else the board's formatMinutes. */
export const formatMinutesOrDash = (min: number | null): string => (min === null ? "-" : formatMinutes(min));

export interface RevenueLine extends Pick<RevenueCell, "won" | "wonValue" | "converted" | "convertedValue"> { label: string }

/** The revenue table, flat: a total line, then every channel, source, campaign and segment that has a deal or a win. Empty = no deal yet. */
export function revenueLines(r: Revenue, ui: ReportUi = REPORT_UI): RevenueLine[] {
  if (r.total.converted === 0 && r.total.won === 0) return [];
  const dims: [string, { key: string | null; won: number; wonValue: number; converted: number; convertedValue: number }[], (k: string | null) => string][] = [
    [ui.revenueChannel, r.byChannel, (k) => k ?? ui.unknown],
    [ui.revenueSource, r.bySource, (k) => k ?? ui.unknown],
    [ui.revenueCampaign, r.byCampaign, (k) => k ?? ui.unknown],
    [ui.revenueSegment, r.bySegment, (k) => (k && k in SEGMENTS ? `${k} (${SEGMENTS[k as keyof typeof SEGMENTS]})` : ui.unknown)],
  ];
  return [
    { label: ui.revenueTotal, ...r.total },
    ...dims.flatMap(([name, rows, label]) => rows.filter((x) => x.converted > 0 || x.won > 0).map((x) => ({ label: `${name}: ${label(x.key)}`, won: x.won, wonValue: x.wonValue, converted: x.converted, convertedValue: x.convertedValue }))),
  ];
}

/** The note that deals in another currency are not in the sums; null when there are none. */
export const revenueNote = (r: Revenue, ui: ReportUi = REPORT_UI): string | null => (r.total.otherCurrency > 0 ? ui.revenueOtherCurrency(r.total.otherCurrency) : null);
