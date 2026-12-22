import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { reportError } from "@/lib/report-error";
import { runAutomations } from "@/lib/automations/engine";
import { OUTBOUND_ACTION_TYPES } from "@/lib/automations/types";
import { setTenantSettings } from "@/lib/tenant-settings";
import { reopenOnHotReply, startHeldReply, startLeadLifecycle } from "./lifecycle-sweep";
import { HOT_INTENT, NEGATIVE_INTENTS, isHot, ownText, readExplee, type ExpleeState } from "./reply-check";
import { splitAddresses, suppressionKey } from "@/lib/suppression/match";
import { changeLeadStatus, type LeadCtx } from "./service";
import { ingestLead, appThreadKey } from "./ingest";
import { leadIntakeSchema } from "./schema";
import {
  expleeClient, getExpleeCreds, getAllPages, ExpleeError,
  type ExpleeHotLead, type ExpleeInboxContact, type ExpleeThread, type ExpleeMessage,
} from "@/lib/integrations/explee";

// Explee replies into the CRM (Áron 2026-12-15: everyone who replied, owner Péter).
// Reads Explee only; writes leads, interactions and suppressions here. Nothing is sent
// to anyone: outbound automations are skipped as in createLead, a new contact whose first
// reply is a no is saved as lost, a no on a lead we already have holds it until a person
// decides (never closed here), and only a hot reply gets a call task:
// any other one waits for a person to check it (reply-check.ts).

export const EXPLEE_APP = "explee";
export const EXPLEE_FIRST_SINCE = "2026-11-30T00:00:00.000Z";
const LAST_SYNC_KEY = "expleeLastSyncAt";
const PETER_EMAILS = ["peterznagy@gmail.com", "peter.z.nagy@gmail.com"];
/** Machine replies, not a person answering: no lead. */
const NOT_A_REPLY = new Set(["out_of_office", "auto_reply", "bounce", "bounced"]);

export interface ExpleeSyncResult { created: number; updated: number; skipped: number; messages: number; errors: number; /** Leads newly waiting for a decision on a no. */ held: number }

const idemKey = (campaignId: number, personId: string) => `explee~${campaignId}~${personId}`.toLowerCase();

const isOpen = (l: { outcome: string; convertedDealId: number | null } | null) => l?.outcome === "open" && !l.convertedDealId;

const callIdOf = (messageId: string) => `explee:${messageId}`;

/**
 * Their newest hot reply and newest no in one thread, with when they wrote it (ms, 0 = none or not known). Explee's latest
 * intent speaks for the newest reply. A no without a date counts as the newest word: better one call too few.
 */
function clearWords(messages: ExpleeMessage[], latest: string | null) {
  const replies = messages.filter((m) => m.type === "reply" && !m.erased);
  const newest = (match: (intent: string) => boolean, undated: number) => {
    const all = match(latest ?? "") ? replies : replies.filter((m) => match(m.intent ?? ""));
    const at = (m: ExpleeMessage) => Date.parse(m.ts ?? "") || undated;
    const m = all.reduce<ExpleeMessage | null>((a, b) => (a && at(a) > at(b) ? a : b), null);
    return { m, at: m ? at(m) : 0 };
  };
  const hot = newest((i) => i === HOT_INTENT, 0);
  const no = newest((i) => NEGATIVE_INTENTS.has(i), Infinity);
  return { hot: hot.m, hotAt: hot.at, no: no.m, noAt: no.at };
}

/** The last sync looked for a no and found none. Leads saved before `saidNo` existed do not say. */
const knewNoNo = (customFields: unknown): boolean => (customFields as { explee?: { saidNo?: unknown } } | null)?.explee?.saidNo === false;

const LEAD_SELECT = {
  id: true, companyId: true, customFields: true, outcome: true, convertedDealId: true,
  contact: { select: { personId: true, email: true, person: { select: { email: true } } } },
} as const;

const addressesOf = (l: { contact: { email: string | null; person: { email: string | null } | null } | null } | null) =>
  splitAddresses(l?.contact?.email, l?.contact?.person?.email).filter((a) => a.includes("@"));

/** Every lead of whoever has one of these addresses, however it was typed there, the newest first. */
async function leadsWithAddress(tenantId: number, addresses: string[]) {
  const keys = new Set(addresses.map(suppressionKey));
  if (keys.size === 0) return [];
  // The database narrows it to the domain, the key decides: tags, dots and several addresses in a field are not for SQL.
  const domains = [...keys].map((k) => k.slice(k.lastIndexOf("@"))).flatMap((d) => (d === "@gmail.com" ? [d, "@googlemail.com"] : [d]));
  const at = domains.map((d) => ({ email: { contains: d, mode: "insensitive" as const } }));
  const rows = await db.lead.findMany({
    where: { tenantId, contact: { OR: [...at, ...at.map((person) => ({ person }))] } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: LEAD_SELECT,
  });
  return rows.filter((l) => addressesOf(l).some((a) => keys.has(suppressionKey(a))));
}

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
  const res: ExpleeSyncResult = { created: 0, updated: 0, skipped: 0, messages: 0, errors: 0, held: 0 };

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
      const words = clearWords(t.messages, latest);
      const saved = new Map((await db.interaction.findMany({
        where: { tenantId, callId: { in: t.messages.flatMap((m) => (m.id ? [callIdOf(m.id)] : [])) } }, orderBy: { id: "asc" }, select: { callId: true, leadId: true },
      })).map((i) => [i.callId, i.leadId]));
      // News = no earlier sync saved this very mail. A mail without an id cannot be looked up: `other` answers for it.
      const isNews = (m: ExpleeMessage | null, other: boolean) => (m?.id ? !saved.has(callIdOf(m.id)) : other);

      // The thread's mails go to one lead: its own (Explee key), else the one they are saved on already, else a lead with
      // this address, an open one first. None: a new lead. What they say goes further: a clear reply counts for every open
      // lead with the address (`others`), whatever became of the thread's own.
      const threadKey = appThreadKey(EXPLEE_APP, `idem~${key}`);
      const savedOn = [...saved.values()].filter((id) => id != null).at(-1);
      const own = (await db.lead.findFirst({ where: { tenantId, threadKey }, select: LEAD_SELECT }))
        ?? (savedOn != null ? await db.lead.findFirst({ where: { id: savedOn, tenantId }, select: LEAD_SELECT }) : null);
      const addresses = splitAddresses(email).filter((a) => a.includes("@"));
      const same = await leadsWithAddress(tenantId, addresses.length ? addresses : addressesOf(own));
      const lead = own ?? same.find(isOpen) ?? same[0] ?? null;
      const others = same.filter((l) => isOpen(l) && l.id !== lead?.id);

      // Asked once, asked for good, whatever they wrote after it. Before the skip below: an auto-reply may be their last mail.
      const unsubscribed = t.messages.find((m) => m.intent === "unsubscribe");
      // No address in the thread, or erased there: the one we have for them. An erased person's own data is not taken over.
      for (const address of unsubscribed || latest === "unsubscribe" ? (addresses.length && !t.erased ? addresses : addressesOf(lead)) : []) {
        await db.suppression.upsert({
          where: { tenantId_email: { tenantId, email: address } },
          update: {},
          create: {
            tenantId, email: address, requestedAt: unsubscribed?.ts ? new Date(unsubscribed.ts) : new Date(),
            channel: "email", source: EXPLEE_APP, note: "Explee: leiratkozás",
          },
        });
      }
      if (t.erased) { res.skipped++; continue; }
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

      // On the hot list an auto-reply is only their last mail: they did answer before it. And a new clear reply under it still counts for the leads we have.
      // Explee may mark a no only after we saved the mail: then it is news to the lead it was saved on, if its last sync knew of no no.
      const isNewNo = (other: boolean) => isNews(words.no, other)
        || (lead != null && words.no != null && knewNoNo(lead.customFields) && (!words.no.id || saved.get(callIdOf(words.no.id)) === lead.id));
      const newNoUnder = lead != null && words.no != null && words.noAt >= Math.max(words.hotAt, readExplee(lead.customFields).hotAt ?? 0) && isNewNo(false);
      const newHotUnder = lead != null && words.hotAt > words.noAt && isNews(words.hot, false);
      if (intent && NOT_A_REPLY.has(intent) && !item.hot && !newNoUnder && !newHotUnder) { res.skipped++; continue; }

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
      // Their newest clear word decides, by the time it was written and in whichever campaign; neutral mails do not. The hot
      // list keeps its old entries, so being on it is no news after a no, and neither is a hot reply an earlier sync saved.
      // After an unsubscribe a hot reply counts too: they asked for the call themselves, and the address stays suppressed.
      const hotNews = isNews(words.hot, !isHot(before));
      const newHotWord = hotNews && (latest === HOT_INTENT || words.hot != null);
      /** Where a lead stands with this thread read, by what the lead knew before it. */
      const stand = (known: ExpleeState) => {
        const hotAt = Math.max(words.hotAt, known.hotAt ?? 0);
        const noAt = Math.max(words.noAt, known.noAt ?? 0);
        const saidNo = (noAt > 0 ? hotAt <= noAt : negative) || (known.saidNo && !newHotWord);
        const whyHot = meta.whyHot ?? known.whyHot;
        const hot = isHot({ intent: latest, hot: item.hot || words.hot != null || isHot(known), whyHot, saidNo });
        return { hotAt, noAt: Number.isFinite(noAt) ? noAt : (known.noAt ?? 0), noFor: noAt, saidNo, whyHot, hot };
      };
      const now = stand(before);
      // Only a no that is news: an old one, read again by a full sync, must not undo what a person decided since.
      const newNo = now.saidNo && (negative || words.no != null)
        && isNewNo(!before.saidNo || ((before.noAt ?? 0) > 0 && Number.isFinite(words.noAt) && words.noAt > before.noAt!));
      const noKey = words.no?.id ? callIdOf(words.no.id) : `${key}~${words.no?.ts ?? "undated"}`;

      /** `hold`: ask a person about this no, unless they were asked before. `thread`: what we know of it, on its own lead only. */
      const save = async (id: number, st: ReturnType<typeof stand>, hold: boolean, thread: object | null, mail?: string) => {
        const asked = await db.$transaction(async (tx) => {
          // Read again under a lock: the no we ask about must not be lost to, or asked twice by, another write.
          await tx.$queryRaw`SELECT "id" FROM "leads" WHERE "id" = ${id} AND "tenant_id" = ${tenantId} FOR UPDATE`;
          const fresh = ((await tx.lead.findFirst({ where: { id, tenantId }, select: { customFields: true } }))?.customFields ?? (id === leadId ? cf : {})) as Record<string, unknown>;
          let { askNo, askedNos = [], mails = [] } = readExplee(fresh);
          const ask = st.saidNo && hold && !askedNos.includes(noKey);
          if (!st.saidNo) askNo = null; // a newer hot reply answers it
          else if (ask) {
            const newest = await tx.leadStatusHistory.findFirst({ where: { tenantId, leadId: id }, orderBy: { id: "desc" }, select: { id: true } });
            askNo = { key: noKey, after: newest?.id ?? 0 };
            askedNos = [...askedNos, noKey];
          }
          if (mail) mails = [...new Set([...mails, mail])];
          const { hot, whyHot, saidNo, hotAt, noAt } = st;
          await tx.lead.updateMany({
            where: { id, tenantId },
            data: { customFields: { ...fresh, explee: { ...(thread ?? (fresh.explee as object | undefined)), whyHot, hot, saidNo, hotAt, noAt, askNo, askedNos, mails } } as unknown as Prisma.InputJsonValue },
          });
          return ask;
        });
        if (asked) res.held++;
      };

      // Everything below comes before the write that remembers this run's mails: a run that fails here sees the same news
      // again. The thread's own lead is last, because a no marked late is news only until that lead knows of it.
      const newYes = newHotWord && !now.saidNo;
      const mail = newNo ? words.no : words.hot;
      for (const o of newNo || newYes ? others : []) {
        const was = readExplee(o.customFields);
        const st = stand(was);
        if (st.hot && !isHot(was)) await startHeldReply(tenantId, o.id, { userId: null, agentId: EXPLEE_APP });
        const whyHot = st.hot ? meta.whyHot ?? words.hot?.body_text ?? was.whyHot : was.whyHot;
        await save(o.id, { ...st, whyHot }, newNo, null, mail?.id ? callIdOf(mail.id) : undefined);
      }
      if (!isNew && now.hot && !isHot(before)) await startHeldReply(tenantId, leadId, { userId: null, agentId: EXPLEE_APP });
      // Another open lead takes the reply: one person is not called from two.
      if (now.hot && lead?.outcome === "lost" && others.length === 0) {
        await reopenOnHotReply(tenantId, leadId, EXPLEE_APP, { hotAt: now.hotAt, noAt: before.noAt ? now.noFor : 0, news: hotNews });
      }
      // A lead made in this very run from a no is saved as closed: nobody can have touched it. The sync closes no other lead:
      // one we already had waits for a person's decision, with everything on it as it is.
      if (isNew && negative) {
        const r = await changeLeadStatus(leadId, "lost", ctx, { event: "lead_lost", lostReason: "no_need", lostNote: null, fireAutomations: false });
        if ("error" in r) throw new Error(`explee lost close refused: ${r.error}`);
      }
      await save(leadId, now, newNo && (isNew ? !negative : isOpen(lead)), { ...meta, intent: now.saidNo ? latest : intent });

      const rows = t.messages.filter((m) => m.id && !m.erased).map((m) => ({
        tenantId, leadId, companyId, personId, userId: null,
        type: "email", direction: m.type === "reply" ? "inbound" : "outbound",
        notes: [m.subject, m.body_text].filter(Boolean).join("\n\n").slice(0, 20000) || null,
        campaign: meta.campaignName, callId: callIdOf(m.id!), actorAgentId: EXPLEE_APP,
        occurredAt: m.ts ? new Date(m.ts) : new Date(),
      }));
      if (rows.length) res.messages += (await db.interaction.createMany({ data: rows, skipDuplicates: true })).count;

      if (isNew && now.hot) {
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
