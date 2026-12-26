import "server-only";
import { familyFirst } from "@/lib/utils";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { stampActor } from "@/lib/leads/actor-stamp";
import { lockLead, type LeadCtx } from "@/lib/leads/service";
import { loadOfferPdfDoc } from "@/lib/offers/service";
import { offerConfigFromSettings } from "@/lib/offers/offer";
import {
  buildOrderData, nextDocumentNumber, signOffIssue,
  type CompletionData, type DocumentKind, type DocumentData,
} from "./document";
import { MAIN_PERSON, withMain } from "@/lib/opportunities/main-contact";
import { Refused } from "@/lib/work/accept";
import { closeVisits, lockWork, writeStep } from "@/lib/work/service";
import { whoToReach } from "@/lib/work/reach";
import { isFinished } from "@/lib/work/work";

// The papers of a job, DB side. Nothing here sends anything to the customer.
// Invoicing stays manual: the job itself asks for the invoice once it is done.
// shortcut: no számlázz.hu / Billingo API yet (raw60 D14), add it when invoice volume justifies it.

type Result<T = object> = ({ success: true } & T) | { error: string };
type Tx = Prisma.TransactionClient;

/** Insert a document with the next number of its kind. Two at once can pick the same number: `numbered` runs it again. */
async function insertDocument(
  tx: Tx, args: { tenantId: number; leadId: number; workId: number | null; quoteId: number | null; kind: DocumentKind; data: DocumentData; createdById: number | null },
): Promise<{ id: number; number: string }> {
  const year = new Date().getFullYear();
  const existing = await tx.leadDocument.findMany({
    where: { tenantId: args.tenantId, kind: args.kind, number: { startsWith: `${args.kind === "order" ? "MR" : "TI"}-${year}-` } },
    select: { number: true },
  });
  return tx.leadDocument.create({
    data: {
      tenantId: args.tenantId, leadId: args.leadId, workId: args.workId, quoteId: args.quoteId, kind: args.kind,
      number: nextDocumentNumber(args.kind, existing.map((e) => e.number), year),
      data: args.data as unknown as Prisma.InputJsonValue, createdById: args.createdById,
    },
    select: { id: true, number: true },
  });
}

async function numbered<T>(write: (tx: Tx) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await db.$transaction(write, { timeout: 15_000 }); }
    catch (err) { if ((err as { code?: string })?.code !== "P2002" || attempt >= 4) throw err; }
  }
}

/**
 * The Megrendelő for an accepted offer (raw60 D13: acceptance makes an order,
 * not an invoice). One per quote; calling it again returns the existing one.
 */
export async function createOrderDocument(quoteId: number, ctx: LeadCtx): Promise<Result<{ documentId: number; number: string }>> {
  const { tenantId } = ctx;
  const prior = await db.leadDocument.findFirst({ where: { tenantId, quoteId, kind: "order" }, select: { id: true, number: true } });
  if (prior) return { success: true, documentId: prior.id, number: prior.number };
  const q = await db.quote.findFirst({
    where: { id: quoteId, tenantId, status: "accepted", leadId: { not: null } },
    select: { leadId: true, acceptedAt: true, work: { select: { id: true } } },
  });
  if (!q?.leadId) return { error: "An order form is only made from an accepted offer" };
  const offer = await loadOfferPdfDoc(quoteId, tenantId);
  if (!offer) return { error: "Offer not found" };
  const leadId = q.leadId;
  const doc = await numbered(async (tx) => await tx.leadDocument.findFirst({ where: { tenantId, quoteId, kind: "order" }, select: { id: true, number: true } }) ?? insertDocument(tx, {
    tenantId, leadId, workId: q.work?.id ?? null, quoteId, kind: "order",
    data: buildOrderData(offer, q.acceptedAt ?? new Date()), createdById: ctx.userId,
  }));
  audit("lead", q.leadId, "update", null, { document: doc.number, kind: "order", quoteId }, { tenantId, actor: ctx.actor, actorAgentId: ctx.actorAgentId });
  return { success: true, documentId: doc.id, number: doc.number };
}

export interface SignOffInput {
  signerName: string;
  /** PNG data URL from the signature canvas. */
  signature: string;
  doneScope: string;
  scopeChange?: { text: string; newNetHuf: number } | null;
}

/**
 * On-site sign-off (raw60 D16): the customer signs on the tablet, and the signed sheet and the end of the job are written together
 * with a server timestamp. A retry, a timeout or a double tap finds the job done and gets the sheet it already has (Vanda #B1).
 * A changed scope carries its new price to the job: that is what the invoice is for.
 */
export async function signOffWork(workId: number, input: SignOffInput, ctx: LeadCtx): Promise<Result<{ documentId: number; number: string }>> {
  const { tenantId, userId } = ctx;
  const issue = signOffIssue(input);
  if (issue) return { error: issue };
  if (ctx.actor !== "user" || userId == null) return { error: "Only a person can do this" };
  const [work, tenant] = await Promise.all([
    db.work.findFirst({
      where: { id: workId, tenantId },
      select: {
        leadId: true, companyId: true, company: { select: { name: true } },
        person: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, contacts: { where: { endedAt: null }, orderBy: { id: "desc" }, select: { companyId: true, phone: true, email: true } } } },
        lead: { select: { customFields: true, sourceApp: true, people: MAIN_PERSON, contact: { select: { email: true, phone: true, personId: true, person: { select: { firstName: true, lastName: true, phone: true, email: true } } } } } },
      },
    }),
    db.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } }),
  ]);
  if (!work) return { error: "Job not found" };
  const lead = withMain(work.lead);
  const { person: p, phone, email } = whoToReach(work.person, lead, work.companyId);
  const scopeChange = input.scopeChange ? { text: input.scopeChange.text.trim(), newNetHuf: Math.round(input.scopeChange.newNetHuf) } : null;
  let made = false;
  try {
    const doc = await numbered(async (tx) => {
      made = false;
      const now = new Date();
      await stampActor(tx, { userId });
      await lockLead(tx, tenantId, work.leadId); // the sale before its job, everywhere
      const w = await lockWork(tx, tenantId, workId, now);
      const papers = (kind: DocumentKind) => tx.leadDocument.findFirst({ where: { tenantId, workId, kind }, orderBy: { id: "desc" }, select: { id: true, number: true } });
      if (w.facts.doneAt) {
        const prior = await papers("completion");
        if (prior) return prior;
        throw new Refused("This job is already marked as done");
      }
      if (isFinished(w.facts)) throw new Refused("This job is over");
      const data: CompletionData = {
        kind: "completion",
        issuer: offerConfigFromSettings(tenant?.settings).issuer,
        customer: {
          company: work.company?.name ?? null,
          contactName: familyFirst(p),
          email, phone,
        },
        orderNumber: (await papers("order"))?.number ?? null,
        signerName: input.signerName.trim(),
        signature: input.signature,
        signedAt: now.toISOString(),
        doneScope: input.doneScope.trim(),
        scopeChange,
      };
      const created = await insertDocument(tx, { tenantId, leadId: work.leadId, workId, quoteId: null, kind: "completion", data, createdById: userId });
      await closeVisits(tx, tenantId, workId, now);
      await writeStep(tx, tenantId, userId, w, {
        event: "signed", note: `${created.number}, ${data.signerName}${scopeChange ? `. New price: net ${new Intl.NumberFormat("en-GB").format(scopeChange.newNetHuf)} Ft (${scopeChange.text})` : ""}`,
        data: { doneAt: now, ...(scopeChange ? { netAmount: scopeChange.newNetHuf } : {}) },
      }, now);
      made = true;
      return created;
    });
    if (made) audit("work", workId, "update", null, { document: doc.number, kind: "completion", scopeChanged: scopeChange != null }, { tenantId, actor: ctx.actor });
    return { success: true, documentId: doc.id, number: doc.number };
  } catch (e) {
    if (e instanceof Refused) return { error: e.message };
    throw e;
  }
}

/** The frozen data of one document of this tenant's lead, for the PDF route. */
export async function loadDocument(leadId: number, documentId: number, tenantId: number) {
  return db.leadDocument.findFirst({
    where: { id: documentId, leadId, tenantId },
    select: { id: true, kind: true, number: true, data: true, createdAt: true },
  });
}
