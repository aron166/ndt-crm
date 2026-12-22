import {
  BarChart3, Building2, CalendarDays, LayoutDashboard, Megaphone, PhoneCall, ScrollText, Settings, Upload, Wallet, type LucideIcon,
} from "lucide-react";

export interface NavItem { href: string; label: string; icon: LucideIcon; also?: string[] }
export interface RoomTab { href: string; label: string; also?: string[] }
export interface Room { key: string; label: string; icon: LucideIcon; tabs: RoomTab[] }

/** The three places of a sale. Every page keeps its own address and its own name, as a tab. PROPOSAL copy. */
export const ROOMS: Room[] = [
  { key: "today", label: "Ma", icon: PhoneCall, tabs: [
    { href: "/", label: "Hívások" },
    { href: "/tasks", label: "Feladatok" },
  ] },
  { key: "clients", label: "Ügyfelek", icon: Building2, tabs: [
    { href: "/leads", label: "Leadek" },
    { href: "/companies", label: "Cégek" },
    { href: "/persons", label: "Személyek" },
    { href: "/companies/past", label: "Régi ügyfelek" },
  ] },
  { key: "money", label: "Pénz", icon: Wallet, tabs: [
    { href: "/quotes", label: "Ajánlatok" },
    { href: "/deals", label: "Munkák" },
    { href: "/invoices", label: "Számlák" },
  ] },
];

/** Not part of a sales day: under Továbbiak. */
export const MORE: NavItem[] = [
  { href: "/marketing", label: "Marketing", icon: Megaphone, also: ["/campaigns"] },
  { href: "/overview", label: "Áttekintés", icon: LayoutDashboard },
  { href: "/analytics", label: "Kimutatások", icon: BarChart3 },
  { href: "/reports/weekly", label: "Heti riport", icon: CalendarDays },
  { href: "/rate-card", label: "Díjszabás", icon: Wallet },
  { href: "/import", label: "Importálás", icon: Upload },
  { href: "/patchnotes", label: "Újdonságok", icon: ScrollText },
  { href: "/settings", label: "Beállítások", icon: Settings },
];

export function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export const isOn = (pathname: string, item: { href: string; also?: string[] }) =>
  [item.href, ...(item.also ?? [])].some((h) => isActive(pathname, h));

/** Where a page belongs. The longest address wins: /companies/past is not "Cégek". */
export function placeOf(pathname: string): { room: Room; tab: RoomTab } | null {
  let best: { room: Room; tab: RoomTab } | null = null;
  for (const room of ROOMS) for (const tab of room.tabs) {
    if (isActive(pathname, tab.href) && (!best || tab.href.length > best.tab.href.length)) best = { room, tab };
  }
  return best;
}
