import {
  Archive, BarChart3, CalendarDays, HardHat, LayoutDashboard, Megaphone, PhoneCall, ScrollText, Settings, TrendingUp, Upload, Wallet, type LucideIcon,
} from "lucide-react";

export interface NavItem { href: string; label: string; icon: LucideIcon; also?: string[] }
export interface RoomTab { href: string; label: string; also?: string[] }
export interface Room { key: string; label: string; icon: LucideIcon; tabs: RoomTab[] }

/** The places of the business, in the order money moves. Every page keeps its own address and its own name, as a tab. */
export const ROOMS: Room[] = [
  { key: "today", label: "Today", icon: PhoneCall, tabs: [
    { href: "/", label: "Calls" },
    { href: "/tasks", label: "Tasks" },
  ] },
  { key: "sales", label: "Sales", icon: TrendingUp, tabs: [
    { href: "/leads", label: "Pipeline" },
    { href: "/quotes", label: "Offers" },
    { href: "/companies", label: "Companies" },
    { href: "/persons", label: "People" },
    { href: "/companies/past", label: "Past clients" },
  ] },
  { key: "work", label: "Work", icon: HardHat, tabs: [
    { href: "/work", label: "Jobs" },
  ] },
  { key: "finance", label: "Finance", icon: Wallet, tabs: [
    { href: "/invoices", label: "Invoices" },
    { href: "/rate-card", label: "Rates" },
  ] },
];

/** Not part of a sales day: under More. */
export const MORE: NavItem[] = [
  { href: "/marketing", label: "Marketing", icon: Megaphone, also: ["/campaigns"] },
  { href: "/overview", label: "Overview", icon: LayoutDashboard },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/reports/weekly", label: "Weekly report", icon: CalendarDays },
  // The board from before jobs were made by an accepted offer. It goes when its rows are moved (V2 step 5).
  { href: "/deals", label: "Old job board", icon: Archive },
  { href: "/import", label: "Import", icon: Upload },
  { href: "/patchnotes", label: "What's new", icon: ScrollText },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export const isOn = (pathname: string, item: { href: string; also?: string[] }) =>
  [item.href, ...(item.also ?? [])].some((h) => isActive(pathname, h));

/** Where a page belongs. The longest address wins: /companies/past is not "Companies". */
export function placeOf(pathname: string): { room: Room; tab: RoomTab } | null {
  let best: { room: Room; tab: RoomTab } | null = null;
  for (const room of ROOMS) for (const tab of room.tabs) {
    if (isActive(pathname, tab.href) && (!best || tab.href.length > best.tab.href.length)) best = { room, tab };
  }
  return best;
}
