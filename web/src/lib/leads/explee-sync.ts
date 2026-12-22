import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { reportError } from "@/lib/report-error";
import { runAutomations } from "@/lib/automations/engine";
import { OUTBOUND_ACTION_TYPES } from "@/lib/automations/types";
import { setTenantSettings } from "@/lib/tenant-settings";
import { reopenOnHotReply, startHeldReply, startLeadLifecycle } from "./lifecycle-sweep";
import { HOT_INTENT, NEGATIVE_INTENTS, isHot, ownText, readExplee } from "./reply-check";
import { changeLeadStatus, type LeadCtx } from "./service";
import { ingestLead, appThreadKey } from "./ingest";
import { leadIntakeSchema } from "./schema";
import {
  expleeClient, getExpleeCreds, getAllPages, ExpleeError,
  type ExpleeHotLead, type ExpleeInboxContact, type ExpleeThread, type ExpleeMessage,
} from "@/lib/integrations/explee";

// Explee replies into the CRM (Áron 2026-12-15: everyone who replied, owner Péter).
// Reads Explee only; writes leads, interactions and suppressions here. Nothing is sent
// to anyone: outbound automations are skipped as in createLead, negative replies are
// closed as lost so nobody calls them by mistake, and only a hot reply gets a call task:
// any other one waits for a person to check it (reply-check.ts).

export const EXPLEE_APP = "explee";
export const EXPLEE_FIRST_SINCE = "2026-11-30T00:00:00.000Z";
const LAST_SYNC_KEY = "expleeLastSyncAt";
const PETER_EMAILS = ["peterznagy@gmail.com", "peter.z.nagy@gmail.com"];
/** Machine replies, not a person answering: no lead. */
const NOT_A_REPLY = new Set(["out_of_office", "auto_reply", "bounce", "bounced"]);

export interface ExpleeSyncResult { created: number; updated: number; skipped: number; messages: number; errors: number }

const idemKey = (campaignId: number, personId: string) => `explee~${campaignId}~${personId}`.toLowerCase();

async function findPeter(tenantId: number): Promise<number | null> {
  const u = await db.user.findFirst({
    where: { tenantId, OR: PETER_EMAILS.map((e) => ({ email: { equals: e, mode: "insensitive" as const } })) },
    select: { id: true },
  });
  return u?.id ?? null;
}

/**
 * First Hungarian phone number in the contact's own replies, above any quoted mail (our outgoing
 * mail carries our number, so quoted text is cut off first).
 * shortcut: Hungarian formats only (+36 / 06), add others when campaigns go abroad.
 */
export function phoneFromReplies(messages: ExpleeMessage[]): string | null {
  for (const m of [...messages].reverse()) {
    if (m.type !== "reply" || m.erased || !m.body_text) continue;
    const hit = /(?:\+36|\b06)[\s\-/().]*\d{1,2}[\s\-/().]*\d{3}[\s\-/().]*\d{3,4}\b/.exec(ownText(m.body_text));
    if (hit) return hit[0].replace(/\s+/g, " ").trim();
  }
  return null;
}

export async function syncExplee(
  tenantId: number,
  fetchImpl: typeof fetch = fetch,
  full = false, // the button re-reads every thread (new sent mails, late phone numbers); the cron only what is new
): Promise<ExpleeSyncResult | { error: string }> {
  const creds = await getExpleeCreds(tenantId);
  if (!creds) return { error: "Az Explee nincs bekötve, vagy az API kulcs nem jó." };
  const startedAt = new Date().toISOString();
  const tenant = await db.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
  const stored = (tenant?.settings as Record<string, unknown> | null)?.[LAST_SYNC_KEY] as string | undefined;
  const since = full ? EXPLEE_FIRST_SINCE : (stored ?? EXPLEE_FIRST_SINCE);

  const client = expleeClient(creds.apiKey, fetchImpl);
  const { campaigns } = await client.get<{ campaigns: { id: number; name?: string | null }[] }>(
    "/autogtm/campaigns", { project_id: creds.projectId });
  const campaignName = new Map(campaigns.map((c) => [c.id, c.name ?? null]));

  const hot = await getAllPages<ExpleeHotLead>(client, "/autogtm/hot-leads", "leads", { project_id: creds.projectId, since });
  const inbox: ExpleeInboxContact[] = [];
  for (const tab of ["need_reply", "replied"]) {
    inbox.push(...await getAllPages<ExpleeInboxContact>(client, `/autogtm/projects/${creds.projectId}/inbox`, "contacts", { tab }));
  }

  // One entry per (campaign, person): hot leads carry why_hot, the inbox carries everyone else who replied.
  const todo = new Map<string, { campaignId: number; personId: string; whyHot: string | null; intent: string | null; hot: boolean }>();
  for (const h of hot) {
    if (h.erased || !h.person_id) continue;
    todo.set(idemKey(h.campaign_id, h.person_id), { campaignId: h.campaign_id, personId: h.person_id, whyHot: h.why_hot ?? null, intent: null, hot: true });
  }
  for (const c of inbox) {
    if (c.erased || !c.person_id || c.campaign_id == null || !(c.reply_count ?? 0)) continue;
    if (!c.latest_reply_at || new Date(c.latest_reply_at) < new Date(since)) continue;
    const k = idemKey(c.campaign_id, c.person_id);
    const prev = todo.get(k);
    todo.set(k, { campaignId: c.campaign_id, personId: c.person_id, whyHot: prev?.whyHot ?? null, intent: c.latest_intent ?? prev?.intent ?? null, hot: prev?.hot ?? false });
  }

  const ownerId = await findPeter(tenantId);
  const ctx: LeadCtx = { tenantId, userId: null, actor: "agent", actorAgentId: EXPLEE_APP };
  const res: ExpleeSyncResult = { created: 0, updated: 0, skipped: 0, messages: 0, errors: 0 };

  for (const [key, item] of todo) {
    try {
      // A thread Explee no longer has (erased person, deleted campaign) is skipped, not retried forever.
      const t = await client.get<ExpleeThread>(`/autogtm/campaigns/${item.campaignId}/inbox/${encodeURIComponent(item.personId)}`)
        .catch((e) => { if (e instanceof ExpleeError && (e.status === 404 || e.status === 410)) return null; throw e; });
      if (!t) { res.skipped++; continue; }
      const latest = t.latest_intent ?? item.intent;
      const intent = latest ?? (item.hot ? HOT_INTENT : null);
      const p = t.lead ?? {};
      const email = p.email?.trim() || null;
      // Asked once, asked for good, whatever they wrote after it. Before the skip below: an auto-reply may be their last mail.
      const unsubscribed = t.messages.find((m) => m.intent === "unsubscribe");
      if (email && !t.erased && (unsubscribed || latest === "unsubscribe")) {
        await db.suppression.upsert({
          where: { tenantId_email: { tenantId, email: email.toLowerCase() } },
          update: {},
          create: {
            tenantId, email: email.toLowerCase(), requestedAt: unsubscribed?.ts ? new Date(unsubscribed.ts) : new Date(),
            channel: "email", source: EXPLEE_APP, note: "Explee: leiratkozás",
          },
        });
      }
      // On the hot list an auto-reply is only their last mail: they did answer before it.
      if (t.erased || (intent && NOT_A_REPLY.has(intent) && !item.hot)) { res.skipped++; continue; }
      const negative = intent != null && NEGATIVE_INTENTS.has(intent);
      const lastInbound = [...t.messages].reverse().find((m) => m.type === "reply" && !m.erased)?.body_text ?? null;
      // Explee profiles rarely carry a phone; people write it in their reply (signature).
      const phone = p.phone?.trim() || phoneFromReplies(t.messages);
      const meta = {
        personId: item.personId, campaignId: item.campaignId, campaignName: campaignName.get(item.campaignId) ?? null,
        intent, whyHot: item.whyHot ?? (intent === HOT_INTENT ? lastInbound : null),
        jobTitle: p.job_title ?? null, domain: p.company_domain ?? null, linkedin: p.linkedin_url ?? null,
        country: p.country ?? null, syncedAt: startedAt,
      };

      // Match: our own earlier sync (Explee key), then any lead with this e-mail, else a new lead.
      const threadKey = appThreadKey(EXPLEE_APP, `idem~${key}`);
      const select = { id: true, companyId: true, customFields: true, outcome: true, convertedDealId: true, contact: { select: { personId: true } } } as const;
      let lead = await db.lead.findFirst({ where: { tenantId, threadKey }, select });
      if (!lead && email) {
        lead = await db.lead.findFirst({
          where: { tenantId, contact: { email: { equals: email, mode: "insensitive" } } },
          orderBy: { createdAt: "desc" }, select,
        });
      }

      let leadId: number;
      let companyId: number | null;
      let personId: number | null;
      let isNew = false;
      if (lead) {
        leadId = lead.id; companyId = lead.companyId ?? null; personId = lead.contact?.personId ?? null;
      } else {
        const name = p.name?.trim() || email || item.personId;
        const intake = leadIntakeSchema.safeParse({
          company_name: p.company_name?.trim() || `(érdeklődő) ${name.slice(0, 200)} (${email ?? phone ?? ""})`,
          contact_name: p.name ?? undefined, contact_email: email ?? undefined, contact_phone: phone ?? undefined,
          message: (meta.whyHot ?? lastInbound ?? "").slice(0, 2000) || undefined,
          source: "explee", channel: "cold_email", campaign: meta.campaignName ?? undefined,
          idempotency_key: key,
        });
        if (!intake.success) { res.skipped++; continue; }
        const r = await db.$transaction((tx) => ingestLead(intake.data, { tenantId, appSlug: EXPLEE_APP }, tx));
        leadId = r.leadId; companyId = r.companyId; personId = r.personId; isNew = !r.deduped;
        if (isNew) await db.lead.updateMany({ where: { id: leadId, tenantId }, data: { assignedToId: ownerId } });
      }

      // A lead synced before the number was known gets it now; a number someone typed is never overwritten.
      if (phone && personId != null) {
        await db.person.updateMany({ where: { id: personId, tenantId, phone: null }, data: { phone } });
        await db.contact.updateMany({ where: { tenantId, personId, endedAt: null, phone: null }, data: { phone } });
      }

      // A new lead already carries ingest's contact snapshot in customFields: merge onto it.
      const current = lead ?? (await db.lead.findFirst({ where: { id: leadId, tenantId }, select: { customFields: true } }));
      const cf = ((current?.customFields as Record<string, unknown> | null) ?? {});
      const before = readExplee(cf);
      const whyHot = meta.whyHot ?? before.whyHot;
      // Their newest clear word decides, by the time it was written; neutral mails do not. The hot list keeps its old entries,
      // so being on it is no news after a no. After an unsubscribe a hot reply counts too: they asked for the call themselves,
      // and the address stays suppressed. A stored no also outlives a hot reply the last sync had already seen.
      const replies = t.messages.filter((m) => m.type === "reply");
      const newest = (match: (m: ExpleeMessage) => boolean, undated: number) =>
        Math.max(0, ...replies.filter(match).map((m) => Date.parse(m.ts ?? "") || undated));
      const hotAt = newest((m) => m.intent === HOT_INTENT || latest === HOT_INTENT, 0);
      const noAt = newest((m) => NEGATIVE_INTENTS.has(m.intent ?? ""), Infinity);
      const lastSync = Date.parse(String((cf.explee as { syncedAt?: unknown } | undefined)?.syncedAt)) || 0;
      const saidNo = latest !== HOT_INTENT && (negative || (noAt > 0 && hotAt <= noAt) || (before.saidNo && hotAt <= lastSync));
      const hot = isHot({ intent: latest, hot: item.hot || replies.some((m) => m.intent === HOT_INTENT) || isHot(before), whyHot, saidNo });
      // Before the write below, which ends the waiting.
      if (!isNew && hot && !isHot(before)) await startHeldReply(tenantId, leadId, { userId: null, agentId: EXPLEE_APP });
      if (hot && lead?.outcome === "lost") {
        await reopenOnHotReply(tenantId, leadId, EXPLEE_APP, { hotAt, noAt, news: hotAt && lastSync ? hotAt > lastSync : !isHot(before) });
      }
      await db.lead.updateMany({
        where: { id: leadId, tenantId },
        data: { customFields: { ...cf, explee: { ...meta, intent: saidNo ? latest : intent, whyHot, hot, saidNo } } as Prisma.InputJsonValue },
      });

      const rows = t.messages.filter((m) => m.id && !m.erased).map((m) => ({
        tenantId, leadId, companyId, personId, userId: null,
        type: "email", direction: m.type === "reply" ? "inbound" : "outbound",
        notes: [m.subject, m.body_text].filter(Boolean).join("\n\n").slice(0, 20000) || null,
        campaign: meta.campaignName, callId: `explee:${m.id}`, actorAgentId: EXPLEE_APP,
        occurredAt: m.ts ? new Date(m.ts) : new Date(),
      }));
      if (rows.length) res.messages += (await db.interaction.createMany({ data: rows, skipDuplicates: true })).count;

      if (negative) {
        // Only an open, unconverted lead is closed: a won customer answering a cold mail stays won.
        if (isNew || (lead?.outcome === "open" && !lead.convertedDealId)) {
          const r = await changeLeadStatus(leadId, "lost", ctx, { event: "lead_lost", lostReason: "no_need", lostNote: null, fireAutomations: false });
          if ("error" in r) throw new Error(`explee lost close refused: ${r.error}`);
        }
      } else if (isNew && hot) {
        // Same internal effects as a manual lead: SLA call task, lead_created rules minus anything outbound.
        await startLeadLifecycle(tenantId, leadId);
        await runAutomations({
          type: "lead_created", tenantId, leadId, companyId, personId, companyName: p.company_name ?? null,
          skipActionTypes: OUTBOUND_ACTION_TYPES,
          fields: {
            company: p.company_name ?? null, source: "explee", channel: "cold_email", campaign: meta.campaignName,
            serviceInterest: null, message: meta.whyHot, sourceApp: EXPLEE_APP, tier: null,
          },
        });
      }
      if (isNew) res.created++; else res.updated++;
    } catch (err) {
      res.errors++;
      reportError("explee.sync.contact", err, { campaignId: item.campaignId });
    }
  }

  // A failed contact keeps the old mark, so the next run sees it again (messages are idempotent).
  if (res.errors === 0) await setTenantSettings(tenantId, { [LAST_SYNC_KEY]: startedAt });
  return res;
}
