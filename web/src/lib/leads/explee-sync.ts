import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { reportError } from "@/lib/report-error";
import { runAutomations } from "@/lib/automations/engine";
import { OUTBOUND_ACTION_TYPES } from "@/lib/automations/types";
import { setTenantSettings } from "@/lib/tenant-settings";
import { splitAddresses } from "@/lib/suppression/match";
import { type ReplyLead, REPLY_LEAD, addressesOf, callOnHotReply, closedLeadsWithAddress, isOpen, openLeadsWithAddress } from "./hot-reply";
import { startLeadLifecycle } from "./lifecycle-sweep";
import { HOT_INTENT, NEGATIVE_INTENTS, findHeldReplies, isHot, ownText, readExplee } from "./reply-check";
import { asActor } from "./actor-stamp";
import { sourceLabel } from "./sources";
import { EXPLEE_APP } from "./lead-phone";
import { mailCallId, proposeLost, withdrawAnswered } from "./proposals";
import { ingestLead, appThreadKey, resolveParty } from "./ingest";
import { leadIntakeSchema, refusedFields } from "./schema";
import {
  expleeClient, getExpleeCreds, getAllPages, ExpleeError,
  type ExpleeHotLead, type ExpleeInboxContact, type ExpleeThread, type ExpleeMessage,
} from "@/lib/integrations/explee";
import { worksInTenant } from "@/lib/access/membership";

// Explee replies into the CRM (Áron 2026-12-15: everyone who replied, owner Péter).
// Reads Explee only; writes leads, interactions and suppressions here. Nothing is sent
// to anyone: outbound automations are skipped as in createLead. A cold "no" is saved with its
// thread but is no lead; on an open lead it only PROPOSES closing (proposals.ts), a person decides
// (Áron 2026-12-22). Only a hot reply gets a call task: any other one waits for a check (reply-check.ts).

export { EXPLEE_APP };
export const EXPLEE_FIRST_SINCE = "2026-11-30T00:00:00.000Z";
const LAST_SYNC_KEY = "expleeLastSyncAt";
const TO_READ_KEY = "expleeToRead";
/** No new contact is started after this: the run is cut off at 60 seconds (the cron route), and what it did must be saved. */
const BUDGET_MS = 40_000;
const PETER_EMAILS = ["peterznagy@gmail.com", "peter.z.nagy@gmail.com"];
/** Doors a person comes through by themselves: a form, a call to us, an ad. */
const CAME_TO_US = new Set(["web_form", "telefon", "meta"].map((s) => sourceLabel(s, null)));
/** Machine replies, not a person answering: no lead. */
const NOT_A_REPLY = new Set(["out_of_office", "auto_reply", "bounce", "bounced"]);

export interface ExpleeSyncResult { created: number; updated: number; skipped: number; messages: number; errors: number; /** Not read, out of time: the next run starts with them. */ left: number }

const idemKey = (campaignId: number, personId: string) => `explee~${campaignId}~${personId}`.toLowerCase();

/** A contact a run did not get done. `seen` is the mark it was first missed under: nobody has seen what they wrote after that. */
interface ToRead { campaignId: number; personId: string; intent: string | null; hot: boolean; seen: string | null; failed?: true }

/** Takes the ones that are done off the list and puts the open ones on, in one statement: the button and the cron may both be running. */
async function saveToRead(tenantId: number, done: string[], open: Record<string, ToRead>): Promise<void> {
  await db.$executeRaw`
    UPDATE "tenants"
       SET "settings" = (CASE WHEN jsonb_typeof("settings") = 'object' THEN "settings" ELSE '{}'::jsonb END)
         || jsonb_build_object(${TO_READ_KEY}::text, ((CASE WHEN jsonb_typeof("settings"->${TO_READ_KEY}::text) = 'object' THEN "settings"->${TO_READ_KEY}::text ELSE '{}'::jsonb END) - ${done}::text[]) || ${JSON.stringify(open)}::jsonb)
     WHERE "id" = ${tenantId}`;
}

async function findPeter(tenantId: number): Promise<number | null> {
  const u = await db.user.findFirst({
    where: { ...worksInTenant(tenantId), OR: PETER_EMAILS.map((e) => ({ email: { equals: e, mode: "insensitive" as const } })) },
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

const SYNC = { userId: null, agentId: EXPLEE_APP };

function messageRows(messages: ExpleeMessage[], o: { tenantId: number; campaign: string | null }) {
  return messages.filter((m) => m.id && !m.erased).map((m) => ({
    tenantId: o.tenantId, userId: null,
    type: "email", direction: m.type === "reply" ? "inbound" : "outbound",
    notes: [m.subject, m.body_text].filter(Boolean).join("\n\n").slice(0, 20000) || null,
    campaign: o.campaign, callId: mailCallId(m.id!), actorAgentId: EXPLEE_APP,
    occurredAt: m.ts ? new Date(m.ts) : new Date(),
  }));
}

/** Somebody who asked to be left alone, lead or not. */
async function suppress(tenantId: number, email: string, askedAt?: string | null): Promise<void> {
  await db.suppression.upsert({
    where: { tenantId_email: { tenantId, email: email.toLowerCase() } },
    update: {},
    create: { tenantId, email: email.toLowerCase(), requestedAt: askedAt ? new Date(askedAt) : new Date(), channel: "email", source: EXPLEE_APP, note: "Explee: leiratkozás" },
  });
}

/** A "no" from somebody who was never a lead: their mails go on the company and the person, no lead is made. Returns the new mails. */
async function saveColdNo(tenantId: number, who: Parameters<typeof resolveParty>[0], rows: ReturnType<typeof messageRows>): Promise<number> {
  if (rows.length === 0) return 0;
  return db.$transaction(async (tx) => {
    // One at a time: the button and the cron would both find no company, and both make one.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('explee_cold_no'), ${tenantId}::int)`;
    // Seen by an earlier run: the same people, also when they left no e-mail address to find them by.
    const seen = await tx.interaction.findFirst({
      where: { tenantId, callId: { in: rows.map((r) => r.callId) }, companyId: { not: null } }, select: { companyId: true, personId: true },
    });
    const { companyId, personId } = seen ?? (await resolveParty(who, tenantId, tx));
    return (await tx.interaction.createMany({ data: rows.map((r) => ({ ...r, companyId, personId })), skipDuplicates: true })).count;
  });
}

/** Merged under a row lock: an app that edits the lead at the same moment loses nothing, and neither do we. */
async function rememberOnLead(tenantId: number, id: number, state: object): Promise<void> {
  await asActor(SYNC, async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "leads" WHERE "id" = ${id} AND "tenant_id" = ${tenantId} FOR UPDATE`;
    const cf = ((await tx.lead.findFirst({ where: { id, tenantId }, select: { customFields: true } }))?.customFields ?? {}) as Record<string, unknown>;
    await tx.lead.updateMany({
      where: { id, tenantId }, data: { customFields: { ...cf, explee: { ...(cf.explee as object | undefined), ...state } } as Prisma.InputJsonValue },
    });
  });
}

/**
 * Their newest hot reply and newest no in one thread, with when they wrote it (ms, 0 = none). Explee's latest intent speaks
 * for the newest reply. Without a date a no is the newest word and a yes the oldest: better one call too few.
 */
function clearWords(messages: ExpleeMessage[], latest: string | null) {
  const replies = messages.filter((m) => m.type === "reply" && !m.erased);
  const newest = (match: (intent: string) => boolean, undated: number) => {
    const at = (m: ExpleeMessage) => Date.parse(m.ts ?? "") || undated;
    const m = (match(latest ?? "") ? replies : replies.filter((r) => match(r.intent ?? "")))
      .reduce<ExpleeMessage | null>((a, b) => (a && at(a) > at(b) ? a : b), null);
    return { m, at: m ? at(m) : match(latest ?? "") ? Date.now() : 0 }; // its mail is not in the thread: they said it all the same
  };
  const hot = newest((i) => i === HOT_INTENT, 1);
  const no = newest((i) => NEGATIVE_INTENTS.has(i), Date.now());
  return { hot: hot.m, hotAt: hot.at, no: no.m, noAt: no.at };
}

export async function syncExplee(
  tenantId: number,
  fetchImpl: typeof fetch = fetch,
  full = false, // the button re-reads every thread (new sent mails, late phone numbers); the cron only what is new
  budgetMs = BUDGET_MS,
): Promise<ExpleeSyncResult | { error: string }> {
  const creds = await getExpleeCreds(tenantId);
  if (!creds) return { error: "Az Explee nincs bekötve, vagy az API kulcs nem jó." };
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();
  const tenant = await db.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
  const settings = tenant?.settings as Record<string, unknown> | null;
  const stored = settings?.[LAST_SYNC_KEY] as string | undefined;
  const waiting = Object.entries((settings?.[TO_READ_KEY] ?? {}) as Record<string, ToRead>);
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
  // First the ones the last run had no time for, last the ones that failed: one that always fails holds up nobody.
  const todo = new Map<string, { campaignId: number; personId: string; whyHot: string | null; intent: string | null; hot: boolean; seen: string | null }>();
  const seen = stored ?? null;
  for (const [k, w] of waiting) if (!w.failed) todo.set(k, { ...w, whyHot: null });
  for (const h of hot) {
    if (h.erased || !h.person_id) continue;
    const k = idemKey(h.campaign_id, h.person_id);
    todo.set(k, { campaignId: h.campaign_id, personId: h.person_id, whyHot: h.why_hot ?? null, intent: null, hot: true, seen: todo.has(k) ? todo.get(k)!.seen : seen });
  }
  for (const c of inbox) {
    if (c.erased || !c.person_id || c.campaign_id == null || !(c.reply_count ?? 0)) continue;
    if (!c.latest_reply_at || new Date(c.latest_reply_at) < new Date(since)) continue;
    const k = idemKey(c.campaign_id, c.person_id);
    const prev = todo.get(k);
    todo.set(k, { campaignId: c.campaign_id, personId: c.person_id, whyHot: prev?.whyHot ?? null, intent: c.latest_intent ?? prev?.intent ?? null, hot: prev?.hot ?? false, seen: prev ? prev.seen : seen });
  }
  for (const [k, w] of waiting) {
    if (!w.failed) continue;
    const now = todo.get(k);
    todo.delete(k); // to the end of the list
    todo.set(k, { ...w, whyHot: now?.whyHot ?? null, intent: now?.intent ?? w.intent, hot: w.hot || (now?.hot ?? false) });
  }

  const ownerId = await findPeter(tenantId);
  const res: ExpleeSyncResult = { created: 0, updated: 0, skipped: 0, messages: 0, errors: 0, left: 0 };
  const done: string[] = [];
  const again: Record<string, ToRead> = {};

  for (const [key, item] of todo) {
    const toRead: ToRead = { campaignId: item.campaignId, personId: item.personId, intent: item.intent, hot: item.hot, seen: item.seen };
    // One is always read, or slow lists could keep every run from getting anywhere.
    if (done.length + res.errors > 0 && Date.now() - startedMs >= budgetMs) {
      again[key] = toRead;
      res.left++;
      continue;
    }
    done.push(key);
    try {
      // A thread Explee no longer has (erased person, deleted campaign) is skipped, not retried forever.
      const t = await client.get<ExpleeThread>(`/autogtm/campaigns/${item.campaignId}/inbox/${encodeURIComponent(item.personId)}`)
        .catch((e) => { if (e instanceof ExpleeError && (e.status === 404 || e.status === 410)) return null; throw e; });
      if (!t) { res.skipped++; continue; }
      const latest = t.latest_intent ?? item.intent;
      const intent = latest ?? (item.hot ? HOT_INTENT : null);
      const p = t.lead ?? {};
      const email = p.email?.trim() || null;
      const negative = intent != null && NEGATIVE_INTENTS.has(intent);
      const words = clearWords(t.messages, latest);

      // The thread's mails go to one lead: its own (Explee key), else the one they are on already, else an open lead with this
      // address, else a closed one, else a new one. What they SAY goes further: it counts for every open lead with the address.
      const saved = new Map((await db.interaction.findMany({
        where: { tenantId, callId: { in: t.messages.flatMap((m) => (m.id ? [mailCallId(m.id)] : [])) } }, orderBy: { id: "asc" }, select: { callId: true, leadId: true },
      })).map((m) => [m.callId, m.leadId]));
      const savedOn = [...saved.values()].findLast((id) => id != null);
      const own = (await db.lead.findFirst({ where: { tenantId, threadKey: appThreadKey(EXPLEE_APP, `idem~${key}`) }, select: REPLY_LEAD }))
        ?? (savedOn != null ? await db.lead.findFirst({ where: { id: savedOn, tenantId }, select: REPLY_LEAD }) : null);
      const addresses = splitAddresses(email).filter((a) => a.includes("@"));
      const open = await openLeadsWithAddress(tenantId, addresses.length > 0 ? addresses : addressesOf(own));
      const closed = open.length === 0 ? await closedLeadsWithAddress(tenantId, email) : [];
      const lead = own ?? open[0] ?? closed[0] ?? null;

      // The compliance write comes before everything that can skip this person: a later "thank you" or an auto-reply does not undo it.
      const optOut = t.messages.find((m) => m.type === "reply" && m.intent === "unsubscribe");
      if (optOut || intent === "unsubscribe") {
        // No address in the thread: the one we have for them.
        for (const a of addresses.length > 0 ? addresses : addressesOf(lead)) await suppress(tenantId, a, optOut?.ts);
      }
      if (t.erased) { res.skipped++; continue; }
      // On the hot list, or with a clear word under it, an auto-reply is only their last mail: they did answer before it.
      if (intent && NOT_A_REPLY.has(intent) && !item.hot && !words.hotAt && !words.noAt) { res.skipped++; continue; }
      const replies = t.messages.filter((m) => m.type === "reply" && !m.erased);
      const lastInbound = [...t.messages].reverse().find((m) => m.type === "reply" && !m.erased)?.body_text ?? null;
      // Explee profiles rarely carry a phone; people write it in their reply (signature).
      const phone = p.phone?.trim() || phoneFromReplies(t.messages);
      const meta = {
        personId: item.personId, campaignId: item.campaignId, campaignName: campaignName.get(item.campaignId) ?? null,
        intent, whyHot: item.whyHot ?? (intent === HOT_INTENT ? lastInbound : null),
        jobTitle: p.job_title ?? null, domain: p.company_domain ?? null, linkedin: p.linkedin_url ?? null,
        country: p.country ?? null, syncedAt: startedAt,
      };

      let leadId: number;
      let companyId: number | null;
      let personId: number | null;
      let isNew = false;
      if (lead) {
        leadId = lead.id; companyId = lead.companyId ?? null; personId = lead.contact?.personId ?? null;
      } else {
        // The field can hold several addresses, or something that is none: one bad value must not lose the person.
        const address = addresses.find((a) => leadIntakeSchema.shape.contact_email.safeParse(a).success);
        const name = p.name?.trim() || email || item.personId;
        const intake = leadIntakeSchema.safeParse({
          company_name: p.company_name?.trim() || `(érdeklődő) ${name.slice(0, 200)} (${email ?? phone ?? ""})`,
          contact_name: p.name ?? undefined, contact_email: address, contact_phone: phone ?? undefined,
          message: (meta.whyHot ?? lastInbound ?? "").slice(0, 2000) || undefined,
          source: "explee", channel: "cold_email", campaign: meta.campaignName ?? undefined,
          idempotency_key: key,
        });
        if (!intake.success) {
          // Not read again unless they write again, so somebody has to look: the id finds them in Explee, no personal data here.
          reportError("explee.sync.refused", new Error(`reply not saved: ${refusedFields(intake.error)}`), { campaignId: item.campaignId, personId: item.personId });
          res.skipped++;
          continue;
        }
        // Their last word is the no. A neutral mail after one ("and how much is it?") waits for a check instead: somebody has to see it.
        const lastReal = replies.findLast((m) => !NOT_A_REPLY.has(m.intent ?? ""))?.intent ?? "";
        if (!item.hot && (negative || (NOT_A_REPLY.has(intent ?? "") && NEGATIVE_INTENTS.has(lastReal)))) {
          res.messages += await saveColdNo(tenantId, intake.data, messageRows(t.messages, { tenantId, campaign: meta.campaignName }));
          res.skipped++;
          continue;
        }
        const r = await db.$transaction((tx) => ingestLead(intake.data, { tenantId, appSlug: EXPLEE_APP }, tx));
        leadId = r.leadId; companyId = r.companyId; personId = r.personId; isNew = !r.deduped;
        if (isNew) await asActor(SYNC, (tx) => tx.lead.updateMany({ where: { id: leadId, tenantId }, data: { assignedToId: ownerId } }));
      }

      // A lead synced before the number was known gets it now; a number someone typed is never overwritten.
      if (phone && personId != null) {
        await db.person.updateMany({ where: { id: personId, tenantId, phone: null }, data: { phone } });
        await db.contact.updateMany({ where: { tenantId, personId, endedAt: null, phone: null }, data: { phone } });
      }

      // Their newest clear word decides, by when it was written and in whichever campaign. Neutral mails do not count, and
      // neither does the hot list by itself after a no: it keeps its old entries.
      const before = readExplee(lead?.customFields);
      const news = (m: ExpleeMessage | null, other: boolean) => (m?.id ? !saved.has(mailCallId(m.id)) : other);
      // Explee may mark a mail we already have as hot later. That is news only to a lead nobody has looked at: any other one was
      // worked on or closed with that mail in front of them.
      const waits = words.hot != null && lead != null && (await findHeldReplies(db, tenantId, lead.id)).length > 0;
      const hotNews = (words.hot != null && news(words.hot, false))
        || (!isHot(before) && !before.elsewhere && (words.hot != null ? waits : words.hotAt > 0 || !before.saidNo));
      const hotAt = Math.max(words.hotAt, before.hotAt ?? 0);
      const noAt = Math.max(words.noAt, before.noAt ?? 0);
      const saidNo = noAt > 0 ? hotAt <= noAt : before.saidNo && !(words.hotAt > 0 && hotNews);
      const elsewhere = before.elsewhere === true && !hotNews;
      const whyHot = meta.whyHot ?? before.whyHot;
      const hot = isHot({ intent: latest, hot: item.hot || words.hot != null || isHot(before), whyHot, saidNo, elsewhere });
      const others = open.filter((l) => l.id !== lead?.id);
      const targets = lead && isOpen(lead) ? [lead, ...others] : others;
      const remember = (id: number, state: object) => rememberOnLead(tenantId, id, state);
      let called = leadId;

      // Everything that acts comes before the mails are saved: a run that fails here sees the same news again.
      if (saidNo && words.noAt > 0) {
        // A no is asked about once. An old one, read again, must not undo what a person decided since; one Explee marked late is
        // news to the lead that mail is on. And a lead they sent in themselves after the no is their newer word.
        const fresh = news(words.no, !before.saidNo);
        const late = !before.saidNo && words.no?.id != null && saved.get(mailCallId(words.no.id)) === leadId;
        const cameLater = (l: ReplyLead | null | undefined) => l != null && CAME_TO_US.has(sourceLabel(l.source, null)) && l.createdAt.getTime() > words.noAt;
        const asks = isNew ? [{ id: leadId, own: true }] : targets.map((l) => ({ id: l.id, own: l.id === leadId }));
        for (const l of asks) {
          const row = l.own ? lead : others.find((o) => o.id === l.id);
          const was = readExplee(row?.customFields);
          if (!(fresh || (l.own && late)) || cameLater(row) || (was.hotAt ?? 0) > words.noAt) continue;
          await proposeLost({
            tenantId, leadId: l.id, reason: "no_need", by: EXPLEE_APP, signalId: words.no?.id ? String(words.no.id) : `${key}~${intent}`,
            note: words.no?.body_text ? ownText(words.no.body_text) || words.no.body_text : null,
          });
          if (!l.own) await remember(l.id, { saidNo: true, noAt: words.noAt });
        }
      } else if (hot && hotNews && !isNew && others.every((o) => (readExplee(o.customFields).noAt ?? 0) < Math.max(hotAt, 1))) {
        const yesAt = hotAt || Date.now();
        const thread = [...replies.flatMap((m) => (m.id ? [String(m.id)] : [])), ...[...NEGATIVE_INTENTS].map((i) => `${key}~${i}`)];
        for (const l of targets) {
          await withdrawAnswered(tenantId, l.id, yesAt, thread);
          if (l.id !== leadId) await remember(l.id, { saidNo: false, hotAt: yesAt });
        }
        const wrote = words.hot?.body_text ?? meta.whyHot;
        called = (await callOnHotReply(tenantId, targets, lead && !isOpen(lead) ? [lead, ...closed.filter((c) => c.id !== lead.id)] : [], own?.id ?? null, EXPLEE_APP,
          { hotAt: yesAt, noAt, words: wrote ? ownText(wrote).slice(0, 2000) || null : null, seenUntil: item.seen ? Date.parse(item.seen) || Infinity : Infinity })) ?? leadId;
      }
      // The call went to another lead of theirs: this one, if nobody has looked at it yet, still waits for that.
      const stillWaits = called !== leadId && (await findHeldReplies(db, tenantId, leadId)).length > 0;
      await remember(leadId, {
        ...meta, intent: saidNo ? latest : intent, whyHot, hot: hot && !stillWaits, saidNo, hotAt, noAt, elsewhere: elsewhere || stillWaits,
      });

      const rows = messageRows(t.messages, { tenantId, campaign: meta.campaignName }).map((r) => ({ ...r, leadId, companyId, personId }));
      if (rows.length) res.messages += (await db.interaction.createMany({ data: rows, skipDuplicates: true })).count;
      // Mails saved while this person was only a "no" belong to the lead they became.
      if (rows.length) await db.interaction.updateMany({ where: { tenantId, leadId: null, callId: { in: rows.map((r) => r.callId) } }, data: { leadId } });

      if (isNew && hot) {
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
      again[key] = { ...toRead, failed: true };
      reportError("explee.sync.contact", err, { campaignId: item.campaignId, personId: item.personId });
    }
  }
  if (res.left > 0) reportError("explee.sync.unfinished", new Error(`out of time, ${res.left} contacts left for the next run`));

  // Who is not done yet is written down first, then the mark moves: if this breaks in between, the next run reads some twice
  // (messages are idempotent) and misses nobody.
  if (Object.keys(again).length > 0 || waiting.length > 0) await saveToRead(tenantId, done, again);
  await setTenantSettings(tenantId, { [LAST_SYNC_KEY]: startedAt });
  return res;
}
