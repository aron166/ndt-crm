import {
  ChartColumn, Gauge, HardHat, ListChecks, Megaphone, ScrollText, Settings, TrendingUp, Upload, Wallet, type LucideIcon,
} from "lucide-react";

/** One list of a room: its address, and its name as a tab in the header. */
export interface RoomTab { href: string; label: string }
export interface Room { key: string; label: string; icon: LucideIcon; tabs: RoomTab[] }

const one = (key: string, label: string, icon: LucideIcon, href: string): Room => ({ key, label, icon, tabs: [{ href, label }] });

/** The places of the business, in the order of a day. */
export const ROOMS: Room[] = [
  one("dashboard", "Dashboard", Gauge, "/"),
  { key: "sales", label: "Sales", icon: TrendingUp, tabs: [
    { href: "/leads", label: "Pipeline" },
    { href: "/quotes", label: "Offers" },
    { href: "/companies", label: "Companies" },
    { href: "/persons", label: "People" },
    { href: "/companies/past", label: "Past customers" },
  ] },
  one("tasks", "Tasks", ListChecks, "/tasks"),
  one("work", "Work", HardHat, "/work"),
  one("finance", "Finance", Wallet, "/invoices"),
];

/** The rest of the menu, under the line: not part of a sales day. */
export const MORE: Room[] = [
  { key: "marketing", label: "Marketing", icon: Megaphone, tabs: [
    { href: "/marketing", label: "Content" },
    { href: "/marketing/live", label: "Live" },
    { href: "/campaigns", label: "Campaigns" },
    { href: "/marketing/decisions", label: "Decisions" },
  ] },
  one("report", "Report", ChartColumn, "/reports/weekly"),
  one("import", "Import", Upload, "/import"),
  one("news", "What's new", ScrollText, "/patchnotes"),
  { key: "settings", label: "Settings", icon: Settings, tabs: [
    { href: "/settings/sales", label: "Rules and fields" },
    { href: "/settings/profile", label: "Sender" },
    { href: "/settings/issuer", label: "Issuer" },
    { href: "/settings?tab=integrations", label: "Integrations" },
    { href: "/settings?tab=apikeys", label: "API keys" },
    { href: "/settings/suppressions", label: "Suppression list" },
  ] },
];

export function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export interface Place { room: Room; tab: RoomTab }

/** Where a page belongs. The longest address wins: /companies/past is not "Companies". A tab that is a filter of its page
 *  (/settings?tab=apikeys) is met by its whole address; the bare page belongs to the first of them. */
export function placeOf(address: string): Place | null {
  const all = [...ROOMS, ...MORE].flatMap((room) => room.tabs.map((tab): Place => ({ room, tab })));
  const best = all.filter((p) => isActive(address, p.tab.href)).sort((a, b) => b.tab.href.length - a.tab.href.length)[0];
  if (best) return best;
  return address.includes("?") ? placeOf(address.split("?")[0]) : all.find((p) => p.tab.href.startsWith(`${address}?`)) ?? null;
}

/** What the first part of a breadcrumb says: the list a record came from. The first list of a room goes by the name of the room. */
export const listName = ({ room, tab }: Place) => (tab === room.tabs[0] ? room.label : tab.label);

/** How many things are late, by the address of the list they are on. */
export type Late = Record<string, number>;

export const lateIn = (room: Room, late: Late) => room.tabs.reduce((sum, t) => sum + (late[t.href] ?? 0), 0);
