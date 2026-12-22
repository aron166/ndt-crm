import { db } from "@/lib/db";
import { decrypt, encrypt, isEncrypted } from "@/lib/crypto";
import { reportError } from "@/lib/report-error";

// Google Calendar for callbacks (Áron 2026-12-15). One OAuth client per tenant (Client ID +
// secret typed into the Beállítások card), one refresh token per user, stored encrypted in
// the same integration_credentials row under "user:<id>". Plain fetch, no googleapis package.
// Nothing here ever returns a token to a caller outside the server.

export const GCAL_SLUG = "google_calendar";
export const GCAL_SCOPE = "https://www.googleapis.com/auth/calendar.events";
export const CALLBACK_TAG = "callback";
export const GCAL_STATE_COOKIE = "gcal_oauth_state";
/** Task tag that records the event: `gcal:<userId>:<eventId>` (whose calendar, which event). No migration. */
const EVENT_TAG = "gcal:";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

export function appBaseUrl(): string {
  return (process.env.APP_BASE_URL ?? "https://ndt-crm.vercel.app").replace(/\/+$/, "");
}
export function gcalRedirectUri(): string {
  return `${appBaseUrl()}/api/google-calendar/callback`;
}

const plain = (v: unknown) => (typeof v === "string" && v ? (isEncrypted(v) ? decrypt(v) : v) : "");
const userKey = (userId: number) => `user:${userId}`;

interface GcalApp { clientId: string; clientSecret: string; creds: Record<string, unknown> }

async function loadApp(tenantId: number): Promise<GcalApp | null> {
  const row = await db.integrationCredential.findUnique({
    where: { tenantId_integrationSlug: { tenantId, integrationSlug: GCAL_SLUG } },
  });
  if (!row?.isActive) return null;
  const creds = (row.credentials ?? {}) as Record<string, unknown>;
  const clientId = plain(creds.clientId).trim();
  const clientSecret = plain(creds.clientSecret).trim();
  return clientId && clientSecret ? { clientId, clientSecret, creds } : null;
}

export async function gcalConfigured(tenantId: number): Promise<boolean> {
  return (await loadApp(tenantId)) !== null;
}

export async function isCalendarConnected(tenantId: number, userId: number): Promise<boolean> {
  const app = await loadApp(tenantId);
  return Boolean(app && plain(app.creds[userKey(userId)]));
}

export async function authorizeUrl(tenantId: number, state: string): Promise<string | null> {
  const app = await loadApp(tenantId);
  if (!app) return null;
  const q = new URLSearchParams({
    client_id: app.clientId, redirect_uri: gcalRedirectUri(), response_type: "code", scope: GCAL_SCOPE,
    access_type: "offline", prompt: "consent", state,
  });
  return `${AUTH_URL}?${q.toString()}`;
}

/** Writes one key of the credentials JSON inside Postgres, so two users connecting at once cannot clobber each other. */
async function setCredKey(tenantId: number, key: string, value: string | null): Promise<void> {
  if (value == null) {
    await db.$executeRaw`UPDATE "integration_credentials" SET "credentials" = "credentials" - ${key}, "updated_at" = now()
      WHERE "tenant_id" = ${tenantId} AND "integration_slug" = ${GCAL_SLUG}`;
  } else {
    const patch = JSON.stringify({ [key]: value });
    await db.$executeRaw`UPDATE "integration_credentials" SET "credentials" = "credentials" || ${patch}::jsonb, "updated_at" = now()
      WHERE "tenant_id" = ${tenantId} AND "integration_slug" = ${GCAL_SLUG}`;
  }
}

/** OAuth code -> refresh token, stored encrypted for this user. */
export async function connectWithCode(
  tenantId: number, userId: number, code: string, fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true } | { error: string }> {
  const app = await loadApp(tenantId);
  if (!app) return { error: "not_configured" };
  const res = await fetchImpl(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code, client_id: app.clientId, client_secret: app.clientSecret, redirect_uri: gcalRedirectUri(), grant_type: "authorization_code",
    }),
  });
  if (!res.ok) return { error: "token_exchange" };
  const tok = (await res.json()) as { refresh_token?: string; scope?: string };
  // Granular consent: the user can untick the calendar scope and still return a token.
  if (!(tok.scope ?? "").split(" ").includes(GCAL_SCOPE)) return { error: "missing_scope" };
  if (!tok.refresh_token) return { error: "no_refresh_token" };
  await setCredKey(tenantId, userKey(userId), encrypt(tok.refresh_token));
  return { ok: true };
}

export async function disconnectCalendar(tenantId: number, userId: number, fetchImpl: typeof fetch = fetch): Promise<void> {
  const app = await loadApp(tenantId);
  const refresh = app ? plain(app.creds[userKey(userId)]) : "";
  await setCredKey(tenantId, userKey(userId), null);
  // Best effort: also revoke at Google so the grant does not linger.
  if (refresh) {
    await fetchImpl("https://oauth2.googleapis.com/revoke", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: refresh }),
    }).catch(() => undefined);
  }
}

async function accessTokenFor(tenantId: number, userId: number, fetchImpl: typeof fetch): Promise<string | null> {
  const app = await loadApp(tenantId);
  const refresh = app ? plain(app.creds[userKey(userId)]) : "";
  if (!app || !refresh) return null;
  const res = await fetchImpl(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: app.clientId, client_secret: app.clientSecret, refresh_token: refresh, grant_type: "refresh_token" }),
  });
  if (!res.ok) throw new Error(`google token refresh ${res.status}`);
  return ((await res.json()) as { access_token?: string }).access_token ?? null;
}

const parseTag = (tags: string[]) => {
  const t = tags.find((x) => x.startsWith(EVENT_TAG));
  if (!t) return null;
  const [userId, ...rest] = t.slice(EVENT_TAG.length).split(":");
  return { tag: t, userId: Number(userId), eventId: rest.join(":") };
};

async function deleteEvent(tenantId: number, userId: number, eventId: string, fetchImpl: typeof fetch): Promise<void> {
  const token = await accessTokenFor(tenantId, userId, fetchImpl);
  if (!token) return;
  const res = await fetchImpl(`${EVENTS_URL}/${encodeURIComponent(eventId)}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok && res.status !== 404 && res.status !== 410) throw new Error(`google event delete ${res.status}`);
}

export type EventSync = { ok: true; eventId: string | null } | { warning: string };
// PROPOSAL copy
const WARN = "A hívás beütemezve, de a Google Naptárba nem sikerült beírni.";

/**
 * Bring the Google event of a callback task in line with the task: create it when the task is
 * open with a due date and its assignee has a connected calendar, move it when the date or the
 * assignee changed, delete it when the task is done, cancelled or undated. Never throws: a
 * calendar failure must not lose or block the task.
 */
export async function syncCallbackEvent(
  tenantId: number, taskId: number, fetchImpl: typeof fetch = fetch, fallbackUserId: number | null = null,
): Promise<EventSync> {
  try {
    const task = await db.task.findFirst({
      where: { id: taskId, tenantId },
      select: { id: true, title: true, description: true, dueDate: true, status: true, assignedToId: true, setMembership: true, leadId: true },
    });
    if (!task || !task.setMembership.includes(CALLBACK_TAG)) return { ok: true, eventId: null };
    const prev = parseTag(task.setMembership);
    const live = (task.status === "created" || task.status === "in_progress") && task.dueDate != null && task.assignedToId != null;
    const setTag = async (tag: string | null) => {
      const tags = task.setMembership.filter((x) => !x.startsWith(EVENT_TAG)).concat(tag ? [tag] : []);
      await db.task.updateMany({ where: { id: task.id, tenantId }, data: { setMembership: tags } });
    };

    // Whose calendar: the assignee's when connected; otherwise where the event already is, else the
    // person who scheduled it (Áron 12-15: his callback on Péter's lead made no event). Moves to the
    // assignee on the first sync after they connect.
    const target = live && (await isCalendarConnected(tenantId, task.assignedToId!))
      ? task.assignedToId! : (prev?.userId ?? fallbackUserId);

    if (prev && (!live || prev.userId !== target)) {
      await deleteEvent(tenantId, prev.userId, prev.eventId, fetchImpl);
      await setTag(null);
      if (!live) return { ok: true, eventId: null };
    }
    if (!live) return { ok: true, eventId: null };

    if (target == null) return { ok: true, eventId: null };
    const token = await accessTokenFor(tenantId, target, fetchImpl);
    if (!token) return { ok: true, eventId: null };
    const start = task.dueDate!;
    const body = JSON.stringify({
      summary: task.title,
      description: [task.description, task.leadId ? `${appBaseUrl()}/leads/${task.leadId}` : null].filter(Boolean).join("\n\n"),
      start: { dateTime: start.toISOString() },
      end: { dateTime: new Date(start.getTime() + 30 * 60_000).toISOString() },
      reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 1440 }, { method: "popup", minutes: 15 }] },
    });
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    const keep = prev && prev.userId === target ? prev : null;
    if (keep) {
      const r = await fetchImpl(`${EVENTS_URL}/${encodeURIComponent(keep.eventId)}`, { method: "PATCH", headers, body });
      if (r.ok) return { ok: true, eventId: keep.eventId };
      if (r.status !== 404 && r.status !== 410) throw new Error(`google event patch ${r.status}`);
    }
    const r = await fetchImpl(EVENTS_URL, { method: "POST", headers, body });
    if (!r.ok) throw new Error(`google event create ${r.status}`);
    const id = ((await r.json()) as { id: string }).id;
    await setTag(`${EVENT_TAG}${target}:${id}`);
    return { ok: true, eventId: id };
  } catch (err) {
    reportError("gcal.syncCallbackEvent", err, { taskId });
    return { warning: WARN };
  }
}

/**
 * After a lead move or a logged call: the lead service closes open call tasks in bulk
 * (updateMany), so their events are brought in line here. Run after the commit. Never throws.
 */
export async function syncLeadCallbackEvents(tenantId: number, leadId: number, fetchImpl: typeof fetch = fetch): Promise<void> {
  try {
    const tasks = await db.task.findMany({ where: { tenantId, leadId, setMembership: { has: CALLBACK_TAG } }, select: { id: true } });
    for (const t of tasks) await syncCallbackEvent(tenantId, t.id, fetchImpl);
  } catch (err) {
    reportError("gcal.syncLeadCallbackEvents", err, { leadId });
  }
}

/** Call BEFORE deleting a task row: removes its event, if any. Never throws. */
export async function removeCallbackEvent(tenantId: number, setMembership: string[], fetchImpl: typeof fetch = fetch): Promise<void> {
  const prev = parseTag(setMembership);
  if (!prev) return;
  try { await deleteEvent(tenantId, prev.userId, prev.eventId, fetchImpl); }
  catch (err) { reportError("gcal.removeCallbackEvent", err); }
}
