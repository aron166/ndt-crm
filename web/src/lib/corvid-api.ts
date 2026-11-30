import { z } from "zod";
import { NextResponse } from "next/server";
import { resolveAppKey, rateLimit, type AppKeyContext } from "@/lib/app-key-auth";

// Shared bits of the app-key routes added for the Corvid CRM plug (2026-11-30):
// GET /api/companies, GET /api/suppressions, POST /api/activities, /api/stage-proposals.
// Each route's scope comes from requiredScope() in app-key-auth.ts (method + path), so the scope
// check and the path list live in one place. 401 = no or bad key, 403 = valid key without the scope.

export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status });
}

/** Authenticate (401/403) and rate-limit (429); returns the key context or the error response. */
export async function appKeyCtx(request: Request): Promise<{ key: AppKeyContext } | { res: NextResponse }> {
  const r = await resolveAppKey(request);
  if ("status" in r) return { res: json({ error: r.status === 403 ? "Forbidden: the key lacks the scope for this route" : "Unauthorized" }, r.status) };
  if (!rateLimit(r.key.keyId)) return { res: json({ error: "Rate limit exceeded (30 req/min)" }, 429) };
  return { key: r.key };
}

const emptyToUndef = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

export const PAGE_SIZE_MAX = 100;
/** page, page_size and the optional updated_since (ISO 8601, rows with updated_at >= it). */
export const pagedQuerySchema = z.object({
  page: z.preprocess(emptyToUndef, z.coerce.number().int().positive().default(1)),
  page_size: z.preprocess(emptyToUndef, z.coerce.number().int().positive().max(PAGE_SIZE_MAX).default(25)),
  updated_since: z.preprocess(emptyToUndef, z.coerce.date().optional()),
});

export function pageEnvelope(items: unknown[], total: number, page: number, page_size: number) {
  return { ok: true, items, page, page_size, total, total_pages: Math.ceil(total / page_size) };
}

/** "https://www.Example.hu/kapcsolat?x=1" -> "example.hu"; null when there is no usable host. */
export function domainOf(website: string | null | undefined): string | null {
  const w = website?.trim();
  if (!w) return null;
  try {
    const host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(w) ? w : `https://${w}`).hostname.toLowerCase().replace(/^www\./, "");
    return host.includes(".") ? host : null;
  } catch {
    return null;
  }
}
