import type { ReviewPageData } from "@/lib/content/queries";

export type Version = ReviewPageData["versions"][number];
export type Asset = Version["assets"][number];

export function isHttpUrl(u: string): boolean {
  try {
    return ["http:", "https:"].includes(new URL(u).protocol);
  } catch {
    return false;
  }
}

/** "0c1d...-flyer.pdf" is stored, "flyer.pdf" is shown. */
export const fileNameOf = (path: string): string => path.split("/").pop()?.replace(/^[0-9a-f-]{36}-/, "") ?? path;

/** Where a file opens: its signed address, or the link itself when it is a plain web address. */
export function assetHref(a: Asset, signedUrls: Record<string, string>): string | null {
  if (a.kind !== "link" && a.storagePath) return signedUrls[a.storagePath] ?? null;
  return isHttpUrl(a.url) ? a.url : null;
}

export const dayOf = (iso: string): string => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Europe/Budapest", day: "numeric", month: "short", year: "numeric" });
