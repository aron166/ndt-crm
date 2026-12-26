import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDate(date: Date | string | null | undefined): string {
  if (!date) return "-";
  return new Date(date).toLocaleDateString("en-GB", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatDateTime(date: Date | string | null | undefined): string {
  if (!date) return "-";
  return new Date(date).toLocaleString("en-GB", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatHUF(amount: number | null | undefined): string {
  if (amount == null) return "-";
  return `${new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 }).format(amount)} Ft`;
}

/** Hungarian money for what leaves the system as Hungarian text (mails, documents). The screen uses formatHUF. */
export function formatHUFHu(amount: number | null | undefined): string {
  if (amount == null) return "-";
  return new Intl.NumberFormat("hu-HU", {
    style: "currency",
    currency: "HUF",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function fullName(
  firstName: string | null,
  lastName: string | null
): string {
  return [firstName, lastName].filter((x) => x && x !== "-").join(" ") || "-"; // "-" is stored for a part nobody gave
}

/** "Szabó Márton": the order on Hungarian papers and mails. A part nobody gave is stored as "-" and never written out; null when no name is left. */
export function familyFirst(p: { firstName: string | null; lastName: string | null } | null | undefined): string | null {
  return [p?.lastName, p?.firstName].filter((x) => x && x.trim() !== "-").join(" ").trim() || null;
}

export function formatRelativeTime(date: Date | string | null | undefined): string {
  if (!date) return "-";
  const diffMs = Date.now() - new Date(date).getTime();
  const days = Math.floor(diffMs / 86400000);
  if (days <= 0)  return "today";
  if (days === 1) return "yesterday";
  const ago = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
  if (days < 7)   return ago(days, "day");
  if (days < 30)  return ago(Math.floor(days / 7), "week");
  if (days < 365) return ago(Math.floor(days / 30), "month");
  return ago(Math.floor(days / 365), "year");
}

export function contactFreshness(date: Date | string | null | undefined): string {
  if (!date) return "coral";
  const days = Math.floor((Date.now() - new Date(date).getTime()) / 86400000);
  if (days < 30)  return "mint";
  if (days < 90)  return "mute";
  return "amber";
}
