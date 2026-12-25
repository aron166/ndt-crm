import { db } from "@/lib/db";
import { decrypt, isEncrypted } from "@/lib/crypto";

// Explee (cold-mail platform) read-only client. Áron 2026-12-15: the CRM only READS
// Explee; replying, notes, start/stop and budget stay in Explee. The client exposes a
// single get() that always sends GET, so a write cannot be expressed through it.

const BASE = "https://api.explee.com/public/api/v1";
export const EXPLEE_SLUG = "explee";

export interface ExpleeCreds { apiKey: string; projectId: number }

export async function getExpleeCreds(tenantId: number): Promise<ExpleeCreds | null> {
  const cred = await db.integrationCredential.findUnique({
    where: { tenantId_integrationSlug: { tenantId, integrationSlug: EXPLEE_SLUG } },
  });
  if (!cred?.isActive) return null;
  const c = cred.credentials as Record<string, string>;
  const plain = (v: string | undefined) => (v ? (isEncrypted(v) ? decrypt(v) : v) : "");
  const apiKey = plain(c.apiKey).trim();
  if (!apiKey) return null;
  // The key already knows its projects: a typed id is optional (only needed with several projects).
  let projectId = Number(plain(c.projectId).trim());
  if (!Number.isInteger(projectId) || projectId <= 0) {
    // shortcut: first project of the key, add a picker when an account has more than one
    const r = await expleeClient(apiKey).get<{ projects?: { id: number }[] }>("/autogtm/projects").catch(() => null);
    projectId = Number(r?.projects?.[0]?.id);
    if (!Number.isInteger(projectId) || projectId <= 0) return null;
  }
  return { apiKey, projectId };
}

export class ExpleeError extends Error {
  constructor(public status: number, path: string) {
    super(`Explee ${status} on ${path}`);
  }
}

type Params = Record<string, string | number | undefined | null>;

/** Longer than a normal answer, short enough that one that never comes does not eat the whole run. */
const REQUEST_MS = 8_000;

export function expleeClient(apiKey: string, fetchImpl: typeof fetch = fetch, requestMs = REQUEST_MS) {
  async function get<T>(path: string, params: Params = {}): Promise<T> {
    const url = new URL(BASE + path);
    for (const [k, v] of Object.entries(params)) if (v != null) url.searchParams.set(k, String(v));
    const res = await fetchImpl(url, {
      method: "GET",
      headers: { "X-API-Key": apiKey, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(requestMs),
    });
    if (!res.ok) throw new ExpleeError(res.status, path);
    return (await res.json()) as T;
  }
  return Object.freeze({ get });
}
export type ExpleeClient = ReturnType<typeof expleeClient>;

/** Every row of an offset-paged list. shortcut: capped at 50 pages (5000 rows), raise if a project outgrows it. */
export async function getAllPages<T>(
  client: ExpleeClient, path: string, key: string, params: Params = {},
): Promise<T[]> {
  const out: T[] = [];
  let offset = 0;
  for (let page = 0; page < 50; page++) {
    const r = await client.get<Record<string, unknown>>(path, { ...params, limit: 100, offset });
    out.push(...((r[key] as T[] | undefined) ?? []));
    if (!r.has_more || typeof r.next_offset !== "number") break;
    offset = r.next_offset;
  }
  return out;
}

export interface ExpleeProfile {
  erased?: boolean;
  name?: string | null; email?: string | null; job_title?: string | null;
  company_name?: string | null; company_domain?: string | null; linkedin_url?: string | null;
  country?: string | null; phone?: string | null;
}
export interface ExpleeHotLead extends ExpleeProfile {
  person_id: string; campaign_id: number; why_hot?: string | null; became_hot_at?: string | null;
}
export interface ExpleeInboxContact {
  erased?: boolean; person_id?: string | null; campaign_id?: number | null; email?: string | null;
  latest_intent?: string | null; reply_count?: number; latest_reply_at?: string | null;
}
export interface ExpleeMessage {
  erased?: boolean; id?: string | null; type: string; subject?: string | null; body_text?: string | null;
  intent?: string | null; ts?: string | null;
}
export interface ExpleeThread {
  erased?: boolean; messages: ExpleeMessage[]; latest_intent?: string | null; lead?: ExpleeProfile | null;
}
