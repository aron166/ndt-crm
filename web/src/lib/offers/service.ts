import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { asActor, stampActor } from "@/lib/leads/actor-stamp";
import { audit } from "@/lib/audit";
import { reportError } from "@/lib/report-error";
import { nextQuoteNumber } from "@/lib/quotes/number";
import { sendEmail } from "@/lib/integrations/resend";
import { entryTasks, type OfferType } from "@/lib/leads/lifecycle";
import { agreedAhead } from "@/lib/leads/agreed";
import { changeLeadStatus, lockLead, settleOrder, LIFECYCLE_TASK_TAG, OFFER_OWED, type LeadCtx } from "@/lib/leads/service";
import { jobOffers, jobStart } from "@/lib/leads/deal";
import {
  buildOffer, offerConfigFromSettings, offerTotals, issuerMissing, OFFER_TYPE_BY_TEMPLATE, OFFER_TEMPLATE_LABEL, ACCEPTANCE_TEXT,
  type OfferInput, type OfferMeta, type OfferPdfDoc, type OfferLine,
} from "./offer";
import { renderOfferPdf } from "./pdf";
import { offerStatus, unsureTry, type SendTry } from "./sending";

const actorOf = (ctx: LeadCtx) => ({ userId: ctx.userId, agentId: ctx.actorAgentId });

// Offers from a lead (raw60 D12/D13/D18). Creating an offer is a draft: it sends
// nothing and moves no stage. The email to the lead is a separate, manual button
// (sendLeadOffer), and only a successful send moves the lead to offer_sent through
// the W2 transition table. Acceptance is logged by hand
// ("Ajánlat elfogadva") and moves the lead to ordered.

type Result<T = object> = ({ success: true } & T) | { error: string };
const DAY = 86_400_000;

/** Which event qualifies the lead from its current stage (W2 table). */
const QUALIFY_EVENT: Record<string, string> = {
  new: "call_qualified", contacting: "call_qualified", discovery_booked: "meeting_done_fit",
};

function leadEmail(lead: { customFields: unknown; contact: { email: string | null; person: { email: string | null } | null } | null }): string | null {
  const cf = (lead.customFields ?? {}) as Record<string, unknown>;
  return lead.contact?.email || lead.contact?.person?.email || (typeof cf.contact_email === "string" ? cf.contact_email : null) || null;
}

export interface CompanyMatch { id: number; name: string; city: string | null }

/**
 * Create the draft offer document for a lead. A lead without a company gets the one named here: an offer, and later the deal,
 * needs it. Two customers can share a name, so companies that have it already come back as `matches` with nothing written, until
 * the call says which one (companyId) or that it is another (newCompany). No stage move: that happens when the offer is sent.
 */
export async function createLeadOffer(leadId: number, input: OfferInput & { companyName?: string; companyId?: number; newCompany?: boolean }, ctx: LeadCtx): Promise<Result<{ quoteId: number; hasPlaceholders: boolean }> | { matches: CompanyMatch[] }> {
  const { tenantId } = ctx;
  const lead = await db.lead.findFirst({
    where: { id: leadId, tenantId },
    select: { id: true, status: true, outcome: true, companyId: true, offerType: true, contact: { select: { personId: true } }, company: { select: { name: true } } },
  });
  if (!lead) return { error: "Lead nem található" };
  if (lead.outcome !== "open") return { error: "Lezárt leadhez nem készül ajánlat" };
  const companyName = input.companyName?.replace(/\s+/g, " ").trim().slice(0, 200) || null;
  if (!lead.companyId && !companyName) return { error: "Add meg a cég nevét: anélkül nem készül ajánlat" }; // PROPOSAL copy
  const status = lead.status ?? "new";
  // A demo often ends in a new price, so the offer can be made before and after it too.
  if (!["qualified", "offer_sent", "demo_booked", "demo_done"].includes(status) && !QUALIFY_EVENT[status]) {
    return { error: "Ebből a fázisból nem küldhető ajánlat" };
  }

  if (!lead.companyId && input.companyId) {
    if (!(await db.company.findFirst({ where: { id: input.companyId, tenantId, deletedAt: null }, select: { id: true } }))) return { error: "Ez a cég már nincs a CRM-ben" }; // PROPOSAL copy
  } else if (!lead.companyId && !input.newCompany) {
    // An insensitive "equals" is an ILIKE: % and _ in a name are letters here.
    const name = { equals: companyName!.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const };
    const matches = await db.company.findMany({ where: { tenantId, deletedAt: null, name }, orderBy: { id: "asc" }, take: 5, select: { id: true, name: true, city: true } });
    if (matches.length > 0) return { matches };
  }

  const tenant = await db.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
  const built = buildOffer(input, offerConfigFromSettings(tenant?.settings));
  if ("error" in built) return built;
  const totals = offerTotals(built.lines, built.vatRate);
  const now = new Date();
  const year = now.getFullYear();

  let quoteId = 0;
  let newCompanyId: number | null = null;
  // Quote number = max + 1 under @@unique([tenantId, quoteNumber]): retry on a
  // collision (double click, two users), the same 5 attempts as actions/quotes.ts.
  for (let attempt = 0; ; attempt++) try {
    quoteId = await db.$transaction(async (tx) => {
      let companyId = lead.companyId;
      await stampActor(tx, actorOf(ctx));
      newCompanyId = null;
      if (companyId == null) {
        companyId = input.companyId ?? (newCompanyId = (await tx.company.create({ data: { tenantId, name: companyName!, accountType: "Lead" }, select: { id: true } })).id);
        const { count } = await tx.lead.updateMany({ where: { id: leadId, tenantId, companyId: null }, data: { companyId } });
        if (count === 0) throw new Error("LEAD_GOT_COMPANY"); // a second click named it first
      }
      const existing = await tx.quote.findMany({ where: { tenantId, quoteNumber: { startsWith: `AJ-${year}-` } }, select: { quoteNumber: true } });
      const q = await tx.quote.create({
        data: {
          tenantId, companyId, personId: lead.contact?.personId ?? null, leadId,
          quoteNumber: nextQuoteNumber(existing.map((e) => e.quoteNumber), year),
          title: built.title, status: "draft", vatRate: built.vatRate,
          netAmount: totals.net, vatAmount: totals.vat, grossAmount: totals.gross,
          validUntil: new Date(now.getTime() + built.meta.validityDays * DAY),
          template: input.template, meta: built.meta as unknown as Prisma.InputJsonValue,
          items: {
            create: built.lines.map((l, i) => ({
              tenantId, position: i, description: l.description, quantity: l.quantity, unit: l.unit,
              unitRate: l.unitRate, amount: l.amount,
            })),
          },
        },
        select: { id: true },
      });
      return q.id;
    });
    break;
  } catch (err) {
    if ((err as { code?: string })?.code === "P2002" && attempt < 4) continue;
    if (err instanceof Error && err.message === "LEAD_GOT_COMPANY") return { error: "A lead időközben változott, frissítsd az oldalt" };
    reportError("offers.create", err, { leadId });
    return { error: "Az ajánlat létrehozása nem sikerült" };
  }
  const by = { tenantId, actor: ctx.actor, actorAgentId: ctx.actorAgentId };
  if (newCompanyId != null) audit("company", newCompanyId, "create", null, { name: companyName, leadId }, by);
  // Audit at creation, before the moves, so every path that keeps the quote is recorded.
  audit("quote", quoteId, "create", null, { leadId, template: input.template, hasPlaceholders: built.hasPlaceholders }, by);

  return { success: true, quoteId, hasPlaceholders: built.hasPlaceholders };
}

/**
 * The document for the PDF; null when not this tenant's offer. Issuer, terms and
 * prices are frozen on the quote (meta + lines); the customer block is read live
 * from the person / company, so a corrected name shows on a re-render.
 */
export async function loadOfferPdfDoc(quoteId: number, tenantId: number): Promise<OfferPdfDoc | null> {
  const q = await db.quote.findFirst({
    where: { id: quoteId, tenantId, template: { not: null } },
    include: {
      items: { orderBy: { position: "asc" } },
      company: { select: { name: true } },
      person: { select: { firstName: true, lastName: true, email: true, phone: true } },
    },
  });
  if (!q || !q.meta) return null;
  const lines: OfferLine[] = q.items.map((i) => ({
    description: i.description,
    quantity: i.quantity != null ? Number(i.quantity) : null,
    unit: i.unit,
    unitRate: i.unitRate != null ? Number(i.unitRate) : null,
    amount: i.unitRate != null && i.amount != null ? Number(i.amount) : null,
  }));
  const vatRate = Number(q.vatRate);
  const p = q.person;
  return {
    quoteNumber: q.quoteNumber, title: q.title, createdAt: q.createdAt, validUntil: q.validUntil,
    currency: q.currency, vatRate, totals: offerTotals(lines, vatRate),
    customer: {
      company: q.company?.name ?? null,
      contactName: p ? `${p.lastName} ${p.firstName}`.trim() : null,
      email: p?.email ?? null, phone: p?.phone ?? null,
    },
    lines, meta: q.meta as unknown as OfferMeta,
  };
}

/** True when the document still carries a placeholder (price or issuer legal facts). */
export function offerDocHasPlaceholders(doc: OfferPdfDoc): boolean {
  return !doc.totals.complete || issuerMissing(doc.meta.issuer).length > 0;
}

// PROPOSAL copy
const KNOWN_TO_SERVICE = {
  taken: "A levelezőszolgáltató ezt az ajánlatot egyszer már átvette, ezért nem küldi el újra. Kérdezd meg az ügyfelet: ha megkapta, nyomd meg az „Elküldtem” gombot.",
  busy: "Az előző küldés még folyamatban van. Próbáld újra néhány perc múlva.",
};

/** The tries to send an offer live in the audit log: it is append-only and needs no column of its own. */
async function logSending(tx: Prisma.TransactionClient, quoteId: number, ctx: LeadCtx, from: string, after: { status: string; to?: string; sendKey?: string; refusedTry?: number }): Promise<number> {
  const row = await tx.auditLog.create({
    data: {
      tenantId: ctx.tenantId, actorAgentId: ctx.actorAgentId ?? null, action: "update", entityType: "quote", entityId: quoteId,
      changes: { before: { status: from }, after }, occurredAt: new Date(),
    },
    select: { id: true },
  });
  return row.id;
}

async function sendTries(quoteId: number, tenantId: number): Promise<SendTry[]> {
  const rows = await db.auditLog.findMany({ where: { tenantId, entityType: "quote", entityId: quoteId, action: "update" }, orderBy: { id: "asc" }, select: { id: true, occurredAt: true, changes: true } });
  return rows.map((r) => {
    const after = (r.changes as { after?: { sendKey?: string; refusedTry?: number } | null } | null)?.after;
    return { id: r.id, at: r.occurredAt, key: after?.sendKey, refused: after?.refusedTry };
  });
}

/**
 * The MANUAL send (Péter / Áron press it). Refuses an offer with placeholders,
 * an offer of another tenant, or a lead without an email. Marks the quote sent.
 * `unsure`: the offer went out already, or an earlier try may have, and a repeat could be a second mail, so nothing was sent.
 * It is the question to ask; `again` is the yes.
 */
export async function sendLeadOffer(quoteId: number, ctx: LeadCtx, opts: { again?: boolean } = {}): Promise<Result<{ to: string; warning?: string }> | { error: string; unsure: string }> {
  const { tenantId } = ctx;
  const q = await db.quote.findFirst({
    where: { id: quoteId, tenantId, template: { not: null }, leadId: { not: null } },
    select: {
      id: true, status: true, sentAt: true, updatedAt: true, template: true, leadId: true, companyId: true, personId: true, validUntil: true,
      lead: { select: { status: true, assignedToId: true, outcome: true, customFields: true, contact: { select: { email: true, person: { select: { email: true } } } } } },
    },
  });
  if (!q || !q.lead) return { error: "Ajánlat nem található" };
  const status = offerStatus(q);
  if (status === "sending") return { error: "Az ajánlat küldése már folyamatban van" };
  if (status !== "draft" && status !== "sent") return { error: "Ez az ajánlat már nem küldhető" };
  if (q.lead.outcome !== "open") return { error: "Lezárt leadnek nem küldünk ajánlatot" };
  if (q.validUntil && q.validUntil.getTime() < Date.now()) return { error: "Az ajánlat lejárt: készíts újat" };
  const to = leadEmail(q.lead);
  if (!to) return { error: "A leadnek nincs e-mail címe" };
  const doc = await loadOfferPdfDoc(quoteId, tenantId);
  if (!doc) return { error: "Ajánlat nem található" };
  if (offerDocHasPlaceholders(doc)) return { error: "Az ajánlatban még van egyeztetés alatti adat (ár vagy cégadat): így nem küldhető ki" };

  // The mail service can take a mail and answer too late: we then see an error and the person taps again. The same document
  // to the same address keeps its key until one send is confirmed (sentAt), so that second tap delivers nothing new.
  const idempotencyKey = `offer-${quoteId}-${createHash("sha256").update(JSON.stringify([tenantId, to, q.sentAt, doc])).digest("hex").slice(0, 32)}`;
  const unsure = unsureTry(await sendTries(quoteId, tenantId), q.sentAt, idempotencyKey);
  if (!opts.again && (unsure || status === "sent")) {
    // PROPOSAL copy
    const day = (at: Date) => new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", dateStyle: "medium", timeStyle: "short" }).format(at);
    if (unsure) return {
      error: "Nem küldtük el újra. Ha az ügyfél már megkapta az ajánlatot, nyomd meg az „Elküldtem” gombot.",
      unsure: `Ezt az ajánlatot már megpróbáltuk elküldeni (${day(unsure.at)}), de nem derült ki, hogy kiment-e. Ha most újra elküldöd, az ügyfél kétszer is megkaphatja. Elküldöd újra?`,
    };
    // Only a page that does not know yet that the offer went out still has the button.
    return {
      error: "Nem küldtük el újra: ez az ajánlat már kiment.",
      unsure: `Ez az ajánlat már kiment${q.sentAt ? ` (${day(q.sentAt)})` : ""}. Ha most újra elküldöd, az ügyfél kétszer kapja meg. Elküldöd újra?`,
    };
  }

  let pdf: Uint8Array;
  try {
    pdf = await renderOfferPdf(doc);
  } catch (err) {
    reportError("offers.send.render", err, { quoteId });
    return { error: "Az ajánlat PDF előállítása nem sikerült, próbáld újra" };
  }

  // Claim the quote before sending: two concurrent clicks cannot both send.
  // The try is written down with the claim, so it is known even if this process dies before the answer.
  const tryId = await asActor(actorOf(ctx), async (tx) => {
    const claim = await tx.quote.updateMany({
      where: { id: quoteId, tenantId, status: q.status, updatedAt: q.updatedAt },
      data: { status: "sending" },
    });
    return claim.count === 0 ? null : logSending(tx, quoteId, ctx, status, { status: "sending", to, sendKey: idempotencyKey });
  });
  if (tryId === null) return { error: "Az ajánlat küldése már folyamatban van" };

  const brand = doc.meta.issuer.brand ?? doc.meta.issuer.legalName ?? "";
  const sent = await sendEmail({
    tenantId, to, idempotencyKey,
    subject: `Ajánlat ${doc.quoteNumber}: ${OFFER_TEMPLATE_LABEL[doc.meta.template]} (${brand})`,
    text: [
      "Tisztelt Ügyfelünk!",
      "",
      `Mellékelten küldjük ${doc.quoteNumber} számú ajánlatunkat.`,
      "",
      ACCEPTANCE_TEXT,
      "",
      "Üdvözlettel:",
      brand,
    ].join("\n"),
    companyId: q.companyId, personId: q.personId,
    attachments: [{ filename: `${doc.quoteNumber}.pdf`, content: Buffer.from(pdf).toString("base64") }],
  }).catch((err: unknown) => {
    reportError("offers.send", err, { quoteId });
    return { ok: false as const, error: "Nem sikerült elküldeni az ajánlatot" };
  });
  if (!sent.ok) {
    // Release the claim so the button works again.
    await asActor(actorOf(ctx), async (tx) => {
      await tx.quote.updateMany({ where: { id: quoteId, tenantId, status: "sending" }, data: { status } });
      if ("refused" in sent && sent.refused) await logSending(tx, quoteId, ctx, "sending", { status, refusedTry: tryId });
    });
    const known = "known" in sent ? sent.known : undefined;
    return { error: known ? KNOWN_TO_SERVICE[known] : sent.error };
  }
  await asActor(actorOf(ctx), (tx) => tx.quote.updateMany({ where: { id: quoteId, tenantId, status: "sending" }, data: { status: "sent", sentAt: new Date() } }));
  audit("quote", quoteId, "update", { status }, { status: "sent", to }, { tenantId, actor: ctx.actor, actorAgentId: ctx.actorAgentId });

  // The mail is out: now the lead moves. A refused move never undoes the send.
  const moved = await moveLeadToOfferSent(q.leadId!, q.lead, q.template, ctx).catch((err: unknown) => {
    // Never a failed send: the person would send it again.
    reportError("offers.leadMove", err, { leadId: q.leadId });
    return { error: "a mentés nem sikerült" }; // PROPOSAL copy
  });
  if ("error" in moved) return { success: true, to, warning: `Elküldve, de a lead szakasza nem változott: ${moved.error}` };
  return { success: true, to };
}

/**
 * An offer sent from a stage that does not move: the owed offer is done, and the next step and its follow-up calls start,
 * all of it or nothing. What the customer has a date for before our follow-up stays the next step.
 */
async function offerWentOutLater(tx: Prisma.TransactionClient, leadId: number, from: string, offerType: OfferType, ctx: LeadCtx): Promise<void> {
  const own = { tenantId: ctx.tenantId, leadId };
  const now = new Date();
  await lockLead(tx, ctx.tenantId, leadId);
  const row = await tx.lead.findFirst({
    where: { id: leadId, tenantId: ctx.tenantId, status: from },
    select: { nextAction: true, assignedToId: true, companyId: true, company: { select: { name: true } }, contact: { select: { personId: true, person: { select: { firstName: true, lastName: true } } } } },
  });
  if (!row) return;
  const open = { ...own, status: { in: ["created", "in_progress"] } };
  await tx.task.updateMany({ where: { ...open, title: { startsWith: OFFER_OWED } }, data: { status: "done", completedAt: now } });
  // A revised offer starts its own follow-up. Around a demo the demo's own dates stand, unless the lead waited for this offer.
  const followUp = from === "offer_sent" || (from === "demo_done" && row.nextAction === OFFER_OWED);
  const due = new Date(now.getTime() + 2 * DAY);
  const step = followUp ? (await agreedAhead(tx, ctx.tenantId, leadId, now)).before(due) ?? { nextAction: "Ajánlat utánkövetés", nextDue: due } : null; // PROPOSAL copy
  await tx.lead.updateMany({ where: { id: leadId, tenantId: ctx.tenantId }, data: { offerType, ...(step ? { nextAction: step.nextAction, nextDue: step.nextDue } : {}) } });
  if (!followUp) return;
  await tx.task.updateMany({ where: { ...open, type: "call", setMembership: { has: LIFECYCLE_TASK_TAG } }, data: { status: "cancelled" } }); // the old offer's calls
  const p = row.contact?.person;
  const who = p ? `${p.lastName} ${p.firstName}`.trim() : row.company?.name ?? `Lead #${leadId}`;
  await tx.task.createMany({
    data: entryTasks("offer_sent", "offer_sent", now).map((t) => ({
      ...own, companyId: row.companyId, personId: row.contact?.personId ?? null, assignedToId: row.assignedToId ?? ctx.userId,
      title: `${t.title}: ${who}`, type: t.type, category: "revenue_generating", status: "created", dueDate: t.dueDate, setMembership: [LIFECYCLE_TASK_TAG],
    })),
  });
}

/**
 * The lead follows an offer that went out: qualified when it was not yet, then offer_sent. Later stages stay, but what the
 * lead buys follows the newest offer. A lead nobody owns gets the person who sent it, or it could not move at all.
 */
async function moveLeadToOfferSent(
  leadId: number, lead: { status: string | null; assignedToId: number | null }, template: string | null, ctx: LeadCtx, fresh = true,
): Promise<Result> {
  const from = lead.status ?? "new";
  const offerType = OFFER_TYPE_BY_TEMPLATE[template as keyof typeof OFFER_TYPE_BY_TEMPLATE];
  const steps: [string, string][] = [];
  if (QUALIFY_EVENT[from]) steps.push(["qualified", QUALIFY_EVENT[from]]);
  if (steps.length > 0 || from === "qualified") steps.push(["offer_sent", "offer_sent"]);
  for (const [stage, event] of steps) {
    const r = await changeLeadStatus(leadId, stage, ctx, { event, offerType, ownerId: lead.assignedToId ?? ctx.userId, keepAgreed: true });
    if ("error" in r) return r;
  }
  if (fresh && ["offer_sent", "demo_booked", "demo_done"].includes(from)) {
    // Once more when it fails: the offer may be with the customer already, and then nobody would do this by hand.
    const go = () => asActor(actorOf(ctx), (tx) => offerWentOutLater(tx, leadId, from, offerType, ctx));
    try {
      await go().catch(go);
    } catch (err) {
      reportError("offers.leadFollows", err, { leadId });
      return { error: "A lead következő lépését nem sikerült menteni" }; // PROPOSAL copy
    }
  }
  return { success: true };
}

/**
 * "Elküldtem": the person handed the PDF over themselves (own mail, Viber, on paper). Sends nothing. Same rules as
 * the e-mail button: an offer with a missing price or issuer fact, or an expired one, never counts as sent.
 */
export async function markLeadOfferSent(quoteId: number, ctx: LeadCtx): Promise<Result> {
  const { tenantId } = ctx;
  const q = await db.quote.findFirst({
    where: { id: quoteId, tenantId, template: { not: null }, leadId: { not: null } },
    select: { status: true, sentAt: true, updatedAt: true, template: true, leadId: true, validUntil: true, lead: { select: { status: true, outcome: true, assignedToId: true } } },
  });
  if (!q?.lead) return { error: "Ajánlat nem található" };
  const status = offerStatus(q);
  if (!["draft", "sent", "accepted"].includes(status)) return { error: "Ez az ajánlat már nem jelölhető elküldöttnek" };
  if (q.lead.outcome !== "open") return { error: "A lead már lezárt" };
  // Out already (marked on /quotes, or mailed while the move failed): only the stage is behind.
  if (status !== "draft" && q.status !== "sending") return moveLeadToOfferSent(q.leadId!, q.lead, q.template, ctx, false);
  if (q.validUntil && q.validUntil.getTime() < Date.now()) return { error: "Az ajánlat lejárt: készíts újat" };
  const doc = await loadOfferPdfDoc(quoteId, tenantId);
  if (!doc) return { error: "Ajánlat nem található" };
  if (offerDocHasPlaceholders(doc)) return { error: "Hiányzik az ár vagy a cégadat: készíts új ajánlatot árral" };
  const claim = await asActor(actorOf(ctx), (tx) => tx.quote.updateMany({ where: { id: quoteId, tenantId, status: q.status, updatedAt: q.updatedAt }, data: { status: "sent", sentAt: new Date() } }));
  if (claim.count === 0) {
    const now = await db.quote.findFirst({ where: { id: quoteId, tenantId }, select: { status: true } });
    return now?.status === "sent" ? { success: true } : { error: "Az ajánlat időközben változott, frissítsd az oldalt" };
  }
  const moved = await moveLeadToOfferSent(q.leadId!, q.lead, q.template, ctx);
  if ("error" in moved) {
    // Nothing left the building, so the mark is taken back: the offer and the stage must not disagree.
    await asActor(actorOf(ctx), (tx) => tx.quote.updateMany({ where: { id: quoteId, tenantId, status: "sent" }, data: { status: "draft", sentAt: null } }));
    return moved;
  }
  audit("quote", quoteId, "update", { status: "draft" }, { status: "sent", by: "hand" }, { tenantId, actor: ctx.actor, actorAgentId: ctx.actorAgentId });
  return { success: true };
}

/**
 * "Elfogadta": the lead said yes to THIS offer. The offer, the stage (offer_accepted, or order_placed after a demo) and the
 * order document go together (lib/leads/service, one transaction), so there is nothing to undo here. No invoice (raw60 D13).
 */
export async function acceptLeadOffer(quoteId: number, ctx: LeadCtx): Promise<Result<{ warning?: string }>> {
  const { tenantId } = ctx;
  const load = () => db.quote.findFirst({
    where: { id: quoteId, tenantId, template: { not: null }, leadId: { not: null } },
    select: { id: true, status: true, leadId: true, lead: { select: { status: true } } },
  });
  const q = await load();
  if (!q?.leadId || !q.lead) return { error: "Ajánlat nem található" };
  const done = (x: typeof q | null) => x?.status === "accepted" && (x.lead?.status === "ordered" || x.lead?.status === "won");
  if (done(q)) return { success: true };
  // Only an offer that went out can be accepted (the acceptance is the reply to it).
  if (q.status !== "sent" && q.status !== "accepted") return { error: "Csak kiküldött ajánlat fogadható el" };
  let warning: string | null | undefined;
  if (q.lead.status === "ordered") {
    // Ordered before its offer was in the CRM: the offer catches up, unless this job already has an accepted one.
    const { out } = await jobOffers(db, tenantId, q.leadId, await jobStart(db, tenantId, q.leadId), true);
    if (out?.id !== quoteId) return { error: "Ehhez a munkához már másik ajánlat tartozik" }; // PROPOSAL copy
    await asActor(actorOf(ctx), (tx) => tx.quote.updateMany({ where: { id: quoteId, tenantId, status: "sent" }, data: { status: "accepted", acceptedAt: new Date() } }));
    warning = await settleOrder(q.leadId, "ordered", ctx);
  } else {
    const r = await changeLeadStatus(q.leadId, "ordered", ctx, { event: q.lead.status === "demo_done" ? "order_placed" : "offer_accepted", acceptQuoteId: quoteId });
    if ("error" in r) return done(await load()) ? { success: true } : r; // the other click got there first: this one succeeded too
    warning = r.warning;
  }
  audit("quote", quoteId, "update", { status: q.status }, { status: "accepted" }, { tenantId, actor: ctx.actor, actorAgentId: ctx.actorAgentId });
  return { success: true, ...(warning ? { warning } : {}) };
}
