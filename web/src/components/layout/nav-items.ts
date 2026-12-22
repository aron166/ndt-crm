import {
  BarChart3, Building2, CalendarDays, ClipboardList, FileText, Inbox, KanbanSquare, LayoutDashboard, Megaphone, PhoneCall,
  Receipt, ScrollText, Settings, Upload, Wallet, type LucideIcon,
} from "lucide-react";

export interface NavItem { href: string; label: string; icon: LucideIcon; also?: string[] }

/** The five screens of a sale: the menu on a desktop, the bar at the bottom on a phone. PROPOSAL copy. */
export const DAILY: NavItem[] = [
  { href: "/", label: "Ma", icon: PhoneCall },
  { href: "/leads", label: "Leadek", icon: Inbox },
  { href: "/companies", label: "Ügyfelek", icon: Building2, also: ["/persons"] },
  { href: "/quotes", label: "Ajánlatok", icon: FileText },
  { href: "/tasks", label: "Feladatok", icon: ClipboardList },
];

/** Everything else, under Továbbiak. */
export const MORE: NavItem[] = [
  { href: "/deals", label: "Munkák", icon: KanbanSquare },
  { href: "/invoices", label: "Számlák", icon: Receipt },
  { href: "/marketing", label: "Marketing", icon: Megaphone, also: ["/campaigns"] },
  { href: "/overview", label: "Áttekintés", icon: LayoutDashboard },
  { href: "/analytics", label: "Kimutatások", icon: BarChart3 },
  { href: "/reports/weekly", label: "Heti riport", icon: CalendarDays },
  { href: "/patchnotes", label: "Újdonságok", icon: ScrollText },
  { href: "/rate-card", label: "Díjszabás", icon: Wallet },
  { href: "/import", label: "Importálás", icon: Upload },
  { href: "/settings", label: "Beállítások", icon: Settings },
];

export function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export const isOn = (pathname: string, item: NavItem) => [item.href, ...(item.also ?? [])].some((h) => isActive(pathname, h));
