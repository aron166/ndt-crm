import { en } from "@/lib/en";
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
import { missingBeforeOffer, salesRules } from "@/lib/sales-setup";
import { agreedAhead } from "@/lib/leads/agreed";
import { jobOffers, jobStart } from "@/lib/leads/deal";
import { Refused } from "@/lib/work/accept";
import { changeLeadStatus, lockLead, LIFECYCLE_TASK_TAG, OFFER_OWED, oweOffer, type LeadCtx } from "@/lib/leads/service";
import {
  buildOffer, offerConfigFromSettings, offerTotals, issuerMissing, OFFER_TYPE_BY_TEMPLATE, OFFER_TEMPLATE_LABEL, ACCEPTANCE_TEXT,
  type OfferInput, type OfferMeta, type OfferPdfDoc, type OfferLine,
} from "./offer";
import { renderOfferPdf } from "./pdf";
import { mayHaveMailed, offerStatus, STUCK_SENDING_MS, unsureTry, type SendTry, type TakenBack } from "./sending";
import { MAIN_PERSON, withMain } from "@/lib/opportunities/main-contact";

const actorOf = (ctx: LeadCtx) => ({ userId: ctx.userId, agentId: ctx.actorAgentId });

// Offers from a lead (raw60 D12/D13/D18). Creating an offer is a draft: it sends
// nothing and moves no stage. The email to the lead is a separate, manual button
// (sendLeadOffer), and only a successful send moves the lead to offer_sent through
// the W2 transition table. The yes to it makes the job: acceptOffer in lib/leads/service.ts.

type Result<T = object> = ({ success: true } & T) | { error: string };
const DAY = 86_400_000;
/** The step of an offer that is with them. */
const FOLLOW_UP = "Ajánlat utánkövetés"; // PROPOSAL copy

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
 * Create the draft offer document for a lead: for its company, or for its person when there is none (a private customer). A lead
 * with neither gets the company named here. Two customers can share a name, so companies that have it already come back as `matches` with nothing written, until
 * the call says which one (companyId) or that it is another (newCompany). No stage move: that happens when the offer is sent.
 */
export async function createLeadOffer(leadId: number, input: OfferInput & { companyName?: string; companyId?: number; newCompany?: boolean }, ctx: LeadCtx): Promise<Result<{ quoteId: number; hasPlaceholders: boolean }> | { matches: CompanyMatch[] }> {
  const { tenantId } = ctx;
  const lead = withMain(await db.lead.findFirst({
    where: { id: leadId, tenantId },
    select: { id: true, status: true, outcome: true, companyId: true, offerType: true, people: MAIN_PERSON, contact: { select: { personId: true } }, company: { select: { name: true } } },
  }));
  if (!lead) return { error: "Lead not found" };
  if (lead.outcome !== "open") return { error: "No offer can be made for a closed lead" };
  const companyName = input.companyName?.replace(/\s+/g, " ").trim().slice(0, 200) || null;
  const person = lead.contact?.personId ?? null;
  if (!lead.companyId && !companyName && person == null) return { error: "Enter the company name, or add a person to the opportunity first" };
  const status = lead.status ?? "new";
  // A demo often ends in a new price, so the offer can be made before and after it too.
  if (!["qualified", "offer_sent", "demo_booked", "demo_done"].includes(status) && !QUALIFY_EVENT[status]) {
    return { error: "No offer can be sent from this stage" };
  }

  if (!lead.companyId && !companyName) {
    // A private person.
  } else if (!lead.companyId && input.companyId) {
    if (!(await db.company.findFirst({ where: { id: input.companyId, tenantId, deletedAt: null }, select: { id: true } }))) return { error: "This company is no longer in the CRM" };
  } else if (!lead.companyId && !input.newCompany) {
    // An insensitive "equals" is an ILIKE: % and _ in a name are letters here.
    const name = { equals: companyName!.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const };
    const matches = await db.company.findMany({ where: { tenantId, deletedAt: null, name }, orderBy: { id: "asc" }, take: 5, select: { id: true, name: true, city: true } });
    if (matches.length > 0) return { matches };
  }
  if (input.template !== "demo") {
    const named = !lead.companyId && companyName ? { companyId: input.companyId ?? null } : undefined;
    const missing = await missingBeforeOffer(tenantId, leadId, named);
    // What is asked about a company is written on its page, so it has to be there and belong to the opportunity.
    const where = !named || !missing.some((m) => m.endsWith("(company)")) ? "" : named.companyId ? `. First choose ${companyName} here with Edit` : `. First add ${companyName} under Companies and choose it here with Edit`;
    if (missing.length > 0) return { error: `Before an offer, fill in: ${missing.join(", ")}${where}` };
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
  // collision (double click, two users).
  for (let attempt = 0; ; attempt++) try {
    quoteId = await db.$transaction(async (tx) => {
      let companyId = lead.companyId;
      await stampActor(tx, actorOf(ctx));
      newCompanyId = null;
      if (companyId == null && companyName) {
        companyId = input.companyId ?? (newCompanyId = (await tx.company.create({ data: { tenantId, name: companyName, accountType: "Lead" }, select: { id: true } })).id);
        const { count } = await tx.lead.updateMany({ where: { id: leadId, tenantId, companyId: null }, data: { companyId } });
        if (count === 0) throw new Error("LEAD_GOT_COMPANY"); // a second click named it first
      }
      const existing = await tx.quote.findMany({ where: { tenantId, quoteNumber: { startsWith: `AJ-${year}-` } }, select: { quoteNumber: true } });
      const q = await tx.quote.create({
        data: {
          tenantId, companyId, personId: person, leadId,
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
    if (err instanceof Error && err.message === "LEAD_GOT_COMPANY") return { error: "The lead changed in the meantime, refresh the page" };
    reportError("offers.create", err, { leadId });
    return { error: "Could not create the offer" };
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

const KNOWN_TO_SERVICE = {
  taken: "The mail provider already accepted this offer once, so it will not send it again. Ask the customer: if they got it, press “I sent it”.",
  busy: "The previous send is still in progress. Try again in a few minutes.",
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
    const after = (r.changes as { after?: { sendKey?: string; refusedTry?: number; status?: string; to?: string } | null } | null)?.after;
    return { id: r.id, at: r.occurredAt, key: after?.sendKey, refused: after?.refusedTry, mailed: after?.status === "sent" && !!after.to };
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
  const found = await db.quote.findFirst({
    where: { id: quoteId, tenantId, template: { not: null }, leadId: { not: null } },
    select: {
      id: true, status: true, sentAt: true, updatedAt: true, template: true, leadId: true, companyId: true, personId: true, validUntil: true,
      lead: { select: { status: true, assignedToId: true, outcome: true, customFields: true, people: MAIN_PERSON, contact: { select: { email: true, person: { select: { email: true } } } } } },
    },
  });
  const q = found && { ...found, lead: withMain(found.lead) };
  if (!q || !q.lead) return { error: "Offer not found" };
  const status = offerStatus(q);
  if (status === "sending") return { error: "The offer is already being sent" };
  if (status !== "draft" && status !== "sent") return { error: "This offer can no longer be sent" };
  if (q.lead.outcome !== "open") return { error: "Offers are not sent to a closed lead" };
  if (q.validUntil && q.validUntil.getTime() < Date.now()) return { error: "The offer has expired: make a new one" };
  const to = leadEmail(q.lead);
  if (!to) return { error: "The lead has no email address" };
  const doc = await loadOfferPdfDoc(quoteId, tenantId);
  if (!doc) return { error: "Offer not found" };
  if (offerDocHasPlaceholders(doc)) return { error: "The offer still has details to be agreed (price or company details): it cannot be sent like this" };

  // The mail service can take a mail and answer too late: we then see an error and the person taps again. The same document
  // to the same address keeps its key until one send is confirmed (sentAt), so that second tap delivers nothing new.
  const idempotencyKey = `offer-${quoteId}-${createHash("sha256").update(JSON.stringify([tenantId, to, q.sentAt, doc])).digest("hex").slice(0, 32)}`;
  const unsure = unsureTry(await sendTries(quoteId, tenantId), q.sentAt, idempotencyKey);
  if (!opts.again && (unsure || status === "sent")) {
    // PROPOSAL copy
    const day = (at: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", dateStyle: "medium", timeStyle: "short" }).format(at);
    if (unsure) return {
      error: "Not sent again. If the customer already has the offer, press “I sent it”.",
      unsure: `We already tried to send this offer (${day(unsure.at)}), but could not tell whether it went out. If you send it again, the customer may get it twice. Send again?`,
    };
    // Only a page that does not know yet that the offer went out still has the button.
    return {
      error: "Not sent again: this offer already went out.",
      unsure: `This offer already went out${q.sentAt ? ` (${day(q.sentAt)})` : ""}. If you send it again, the customer gets it twice. Send again?`,
    };
  }

  let pdf: Uint8Array;
  try {
    pdf = await renderOfferPdf(doc);
  } catch (err) {
    reportError("offers.send.render", err, { quoteId });
    return { error: "Could not create the offer PDF, try again" };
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
  if (tryId === null) return { error: "The offer is already being sent" };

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
    return { ok: false as const, error: "Could not send the offer" };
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
    return { error: "saving failed" };
  });
  if ("error" in moved) return { success: true, to, warning: `Sent, but the lead stage did not change: ${en(moved.error)}` };
  return { success: true, to };
}

const whoOf = (l: { company: { name: string } | null; contact: { person: { firstName: string; lastName: string } | null } | null }, leadId: number) =>
  l.contact?.person ? `${l.contact.person.lastName} ${l.contact.person.firstName}`.trim() : l.company?.name ?? `Lead #${leadId}`;

/**
 * An offer sent from a stage that does not move: the owed offer is done, and the next step and its follow-up calls start,
 * all of it or nothing. What the customer has a date for before our follow-up stays the next step.
 * False when the lead left that stage meanwhile.
 */
async function offerWentOutLater(tx: Prisma.TransactionClient, leadId: number, from: string, offerType: OfferType, ctx: LeadCtx): Promise<boolean> {
  const own = { tenantId: ctx.tenantId, leadId };
  const now = new Date();
  await lockLead(tx, ctx.tenantId, leadId);
  const row = withMain(await tx.lead.findFirst({
    where: { id: leadId, tenantId: ctx.tenantId, status: from },
    select: { nextAction: true, assignedToId: true, companyId: true, company: { select: { name: true } }, people: MAIN_PERSON, contact: { select: { personId: true, person: { select: { firstName: true, lastName: true } } } } },
  }));
  if (!row) return false;
  const open = { ...own, status: { in: ["created", "in_progress"] } };
  await tx.task.updateMany({ where: { ...open, title: { startsWith: OFFER_OWED } }, data: { status: "done", completedAt: now } });
  // A revised offer starts its own follow-up. Around a demo the demo's own dates stand, unless the lead waited for this offer.
  const followUp = from === "offer_sent" || (from === "demo_done" && row.nextAction === OFFER_OWED);
  const rules = await salesRules(ctx.tenantId, tx);
  const due = new Date(now.getTime() + rules.followUpDays[0] * DAY);
  const step = followUp ? (await agreedAhead(tx, ctx.tenantId, leadId, now)).before(due) ?? { nextAction: FOLLOW_UP, nextDue: due } : null;
  await tx.lead.updateMany({ where: { id: leadId, tenantId: ctx.tenantId }, data: { offerType, ...(step ? { nextAction: step.nextAction, nextDue: step.nextDue } : {}) } });
  if (!followUp) return true;
  await tx.task.updateMany({ where: { ...open, type: "call", setMembership: { has: LIFECYCLE_TASK_TAG } }, data: { status: "cancelled" } }); // the old offer's calls
  const who = whoOf(row, leadId);
  await tx.task.createMany({
    data: entryTasks("offer_sent", "offer_sent", now, { rules }).map((t) => ({
      ...own, companyId: row.companyId, personId: row.contact?.personId ?? null, assignedToId: row.assignedToId ?? ctx.userId,
      title: `${t.title}: ${who}`, type: t.type, category: "revenue_generating", status: "created", dueDate: t.dueDate, setMembership: [LIFECYCLE_TASK_TAG],
    })),
  });
  return true;
}

/**
 * The lead follows an offer that went out: qualified when it was not yet, then offer_sent. Later stages stay, but what the
 * lead buys follows the newest offer. A lead nobody owns gets the person who sent it, or it could not move at all.
 */
async function moveLeadToOfferSent(
  leadId: number, lead: { status: string | null; assignedToId: number | null }, template: string | null, ctx: LeadCtx, fresh = true, again = true,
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
      if (!(await go().catch(go)) && again) {
        // Moved in the same moment, an offer taken back for one: the lead follows this offer from where it is now.
        const now = await db.lead.findFirst({ where: { id: leadId, tenantId: ctx.tenantId, outcome: "open" }, select: { status: true, assignedToId: true } });
        if (now) return moveLeadToOfferSent(leadId, now, template, ctx, fresh, false);
      }
    } catch (err) {
      reportError("offers.leadFollows", err, { leadId });
      return { error: "Could not save the lead's next step" };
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
  if (!q?.lead) return { error: "Offer not found" };
  const status = offerStatus(q);
  if (!["draft", "sent", "accepted"].includes(status)) return { error: "This offer can no longer be marked as sent" };
  if (q.lead.outcome !== "open") return { error: "The lead is already closed" };
  // Out already (mailed while the move failed): only the stage is behind.
  if (status !== "draft" && q.status !== "sending") return moveLeadToOfferSent(q.leadId!, q.lead, q.template, ctx, false);
  if (q.validUntil && q.validUntil.getTime() < Date.now()) return { error: "The offer has expired: make a new one" };
  const doc = await loadOfferPdfDoc(quoteId, tenantId);
  if (!doc) return { error: "Offer not found" };
  if (offerDocHasPlaceholders(doc)) return { error: "The price or company details are missing: make a new offer with a price" };
  const claim = await asActor(actorOf(ctx), (tx) => tx.quote.updateMany({ where: { id: quoteId, tenantId, status: q.status, updatedAt: q.updatedAt }, data: { status: "sent", sentAt: new Date() } }));
  if (claim.count === 0) {
    const now = await db.quote.findFirst({ where: { id: quoteId, tenantId }, select: { status: true } });
    return now?.status === "sent" ? { success: true } : { error: "The offer changed in the meantime, refresh the page" };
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
 * They refused this price, or "I sent it" was a wrong tap. The sale stays open: with no other offer out it goes back to
 * "qualified", where a new one is owed. Around a demo the stage stays, the demo is what it waits for.
 */
export async function takeBackOffer(quoteId: number, how: TakenBack, ctx: LeadCtx): Promise<Result> {
  const { tenantId } = ctx;
  const q = await db.quote.findFirst({
    where: { id: quoteId, tenantId, template: { not: null }, leadId: { not: null } },
    select: { status: true, sentAt: true, updatedAt: true, quoteNumber: true, leadId: true, work: { select: { id: true } }, lead: { select: { status: true, outcome: true, assignedToId: true } } },
  });
  if (!q?.lead) return { error: "Offer not found" };
  if (q.work) return { error: "A job was made from this offer, so it stays as it is" };
  if (q.lead.outcome !== "open") return { error: "The lead is already closed" };
  if (!["sent", "accepted"].includes(q.status)) return { error: "This offer is not with the customer" };
  if (how === "not_sent" && mayHaveMailed(await sendTries(quoteId, tenantId))) {
    return { error: "This offer went out by email, or may have. Say they refused it, or send a new one" };
  }
  const leadId = q.leadId!;
  const changed = { status: how === "refused" ? "rejected" : "draft", ...(how === "not_sent" ? { sentAt: null, acceptedAt: null } : {}) };
  const before = await jobOffers(db, tenantId, leadId, await jobStart(db, tenantId, leadId));
  const moves = q.lead.status === "offer_sent" && before.outs.every((o) => o.id === quoteId);
  const write = async (tx: Prisma.TransactionClient) => {
    await lockLead(tx, tenantId, leadId);
    const sending = await tx.quote.findFirst({ where: { tenantId, leadId, status: "sending", updatedAt: { gt: new Date(Date.now() - STUCK_SENDING_MS) } }, select: { id: true } });
    if (sending) throw new Refused("Another offer is being sent right now. Try again in a minute");
    const lead = withMain(await tx.lead.findFirst({
      where: { id: leadId, tenantId, outcome: "open" },
      select: { status: true, nextAction: true, nextDue: true, assignedToId: true, companyId: true, company: { select: { name: true } }, people: MAIN_PERSON, contact: { select: { personId: true, person: { select: { firstName: true, lastName: true } } } } },
    }));
    const { outs } = await jobOffers(tx, tenantId, leadId, await jobStart(tx, tenantId, leadId));
    const others = outs.filter((o) => o.id !== quoteId);
    const { count } = await tx.quote.updateMany({ where: { id: quoteId, tenantId, status: q.status, updatedAt: q.updatedAt, work: { is: null } }, data: changed });
    if (count === 0 || !lead || moves !== (lead.status === "offer_sent" && others.length === 0)) throw new Refused("The offer changed in the meantime, refresh the page");
    // The demo was held, so an old offer for it is not what they wait for.
    if (lead.status !== "demo_done" || others.some((o) => o.template !== "demo")) return;
    // After a demo the stage stays. If the sale waited for this offer, its calls end and a new one is owed.
    const calls = await tx.task.updateMany({
      where: { tenantId, leadId, status: { in: ["created", "in_progress"] }, type: "call", title: { startsWith: FOLLOW_UP }, setMembership: { has: LIFECYCLE_TASK_TAG } },
      data: { status: "cancelled" },
    });
    const waited = !!lead.nextAction?.startsWith(FOLLOW_UP); // also "(5. nap)"
    if (calls.count === 0 && !waited) return;
    await oweOffer(tx, tenantId, leadId, lead, whoOf(lead, leadId), lead.assignedToId ?? ctx.userId, new Date(), {});
    // A date agreed with them stays the next step.
    if (!waited) await tx.lead.updateMany({ where: { id: leadId, tenantId }, data: { nextAction: lead.nextAction, nextDue: lead.nextDue } });
  };
  if (moves) {
    const r = await changeLeadStatus(leadId, "qualified", ctx, {
      transition: { from: "offer_sent", event: how === "refused" ? "offer_refused" : "offer_not_sent", to: "qualified", action: null },
      ownerId: q.lead.assignedToId ?? ctx.userId, note: `${q.quoteNumber}: ${how === "refused" ? "refused by the customer" : "it had not gone out"}`,
      keepAgreed: true, fireAutomations: false, first: write,
    });
    if ("error" in r) return r;
  } else {
    try { await asActor(actorOf(ctx), write); } catch (e) { if (e instanceof Refused) return { error: e.message }; throw e; }
  }
  audit("quote", quoteId, "update", { status: q.status }, { status: changed.status, why: how }, { tenantId, actor: ctx.actor, actorAgentId: ctx.actorAgentId });
  return { success: true };
}

/** Never sent, nothing made from it: it may go. */
export async function deleteDraftOffer(quoteId: number, ctx: LeadCtx): Promise<Result> {
  const { tenantId } = ctx;
  const q = await db.quote.findFirst({ where: { id: quoteId, tenantId, template: { not: null } }, select: { quoteNumber: true, updatedAt: true, leadId: true } });
  if (!q) return { error: "Offer not found" };
  if (mayHaveMailed(await sendTries(quoteId, tenantId))) return { error: "This offer went out by email, or may have, so it stays" };
  const { count } = await db.quote.deleteMany({ where: { id: quoteId, tenantId, status: "draft", sentAt: null, updatedAt: q.updatedAt, work: { is: null } } }); // its lines go with it
  if (count === 0) return { error: "Only a draft that never went out can be deleted" };
  audit("quote", quoteId, "delete", { quoteNumber: q.quoteNumber, leadId: q.leadId }, null, { tenantId, actor: ctx.actor, actorAgentId: ctx.actorAgentId });
  return { success: true };
}
