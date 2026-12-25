"use server";

import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { quoteTotals, lineAmount, netTotal, discountError, templateQuoteEditError, type QuoteDiscount } from "@/lib/quotes/calc";
import { readQuoteMeta } from "@/lib/quotes/document";
import { nextQuoteNumber } from "@/lib/quotes/number";
import { QUOTE_STATUSES, type QuoteStatus, OPEN_QUOTE, isFinalQuote } from "@/lib/quotes/status";
import { requireCrmUser } from "@/lib/actor";

const TENANT_ID = 1;

// NOTE: QuoteStatus / QUOTE_STATUSES live in lib/quotes/status (pure module) — a
// "use server" file may only export async functions, and Next's action transform
// rejects even a type re-export here. Import QuoteStatus straight from status.

export interface QuoteLineDTO {
  costCode: string | null;
  description: string;
  quantity: number | null;
  unit: string | null;
  unitRate: number | null;
  amount: number;
  /** false = unchecked: kept on the quote, not printed, not counted (quotes.meta.excluded). */
  included: boolean;
}

export interface QuoteDTO {
  id: number;
  companyId: number;
  companyName: string;
  personId: number | null;
  personName: string | null;
  leadId: number | null;
  dealId: number | null;
  quoteNumber: string;
  title: string;
  status: QuoteStatus;
  currency: string;
  vatRate: number;
  netAmount: number;
  vatAmount: number;
  grossAmount: number;
  validUntil: Date | null;
  notes: string | null;
  sentAt: Date | null;
  acceptedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  /** quotes.meta.discount; null = none. */
  discount: QuoteDiscount | null;
  items: QuoteLineDTO[];
}

export interface QuoteListItem {
  id: number;
  quoteNumber: string;
  title: string;
  status: QuoteStatus;
  companyId: number;
  companyName: string;
  grossAmount: number;
  currency: string;
  validUntil: Date | null;
  /** When it last changed state: accepted, sent, or made. */
  lastAt: Date;
}

export interface QuoteInput {
  companyId: number;
  personId?: number | null;
  leadId?: number | null;
  dealId?: number | null;
  title: string;
  vatRate: number;
  validUntil?: string | null; // ISO date (yyyy-mm-dd) or null
  notes?: string | null;
  discount?: QuoteDiscount | null;
  lines: Array<{
    costCode: string | null;
    description: string;
    quantity: number | null;
    unit: string | null;
    unitRate: number | null;
    included?: boolean;
  }>;
}

const num = (v: unknown): number => (v == null ? 0 : Number(v));

function personName(p: { firstName: string; lastName: string } | null): string | null {
  if (!p) return null;
  return `${p.lastName} ${p.firstName}`.trim();
}

// Drop empty rows (no description AND no amount) so a half-filled draft line
// doesn't persist as junk. Each kept line gets its computed amount.
function prepareLines(lines: QuoteInput["lines"]) {
  return lines
    .filter((l) => (l.description?.trim() ?? "") !== "" || lineAmount(l) > 0)
    .map((l, i) => ({
      position: i,
      costCode: l.costCode?.trim() || null,
      description: l.description?.trim() ?? "",
      quantity: l.quantity ?? null,
      unit: l.unit?.trim() || null,
      unitRate: l.unitRate ?? null,
      amount: lineAmount(l),
      included: l.included !== false,
    }));
}

// Lines as DB rows (no `included` column) + the meta keys for discount and unchecked positions.
// Other meta keys (offer template facts from lib/offers) are kept.
function splitLines(lines: ReturnType<typeof prepareLines>, discount: QuoteDiscount | null | undefined, prevMeta: unknown) {
  const rows = lines.map(({ included: _included, ...row }) => row);
  const excluded = lines.filter((l) => !l.included).map((l) => l.position);
  const prev = prevMeta && typeof prevMeta === "object" ? (prevMeta as Record<string, unknown>) : {};
  const meta = { ...prev, discount: discount ?? null, excluded } as Prisma.InputJsonObject;
  return { rows, meta };
}

function validateInput(input: QuoteInput): string | null {
  if (!input.companyId) return "Cég kötelező";
  if (!input.title?.trim()) return "Cím kötelező";
  if (!Number.isFinite(input.vatRate) || input.vatRate < 0) return "Érvénytelen ÁFA-kulcs";
  const d = input.discount;
  if (d && ((d.type !== "percent" && d.type !== "amount") || (d.label != null && typeof d.label !== "string"))) return "Érvénytelen kedvezmény";
  return discountError(d, netTotal(prepareLines(input.lines ?? [])));
}

const quoteInclude = {
  company: { select: { name: true } },
  person: { select: { firstName: true, lastName: true } },
  items: { orderBy: { position: "asc" } },
} as const;

function toDTO(q: {
  id: number; companyId: number; company: { name: string };
  personId: number | null; person: { firstName: string; lastName: string } | null;
  leadId: number | null; dealId: number | null; quoteNumber: string; title: string;
  status: string; currency: string; vatRate: unknown; netAmount: unknown;
  vatAmount: unknown; grossAmount: unknown; validUntil: Date | null; notes: string | null; meta: unknown;
  sentAt: Date | null; acceptedAt: Date | null; createdAt: Date; updatedAt: Date;
  items: Array<{ costCode: string | null; description: string; quantity: unknown; unit: string | null; unitRate: unknown; amount: unknown }>;
}): QuoteDTO {
  const qm = readQuoteMeta(q.meta);
  return {
    id: q.id,
    companyId: q.companyId,
    companyName: q.company.name,
    personId: q.personId,
    personName: personName(q.person),
    leadId: q.leadId,
    dealId: q.dealId,
    quoteNumber: q.quoteNumber,
    title: q.title,
    status: q.status as QuoteStatus,
    currency: q.currency,
    vatRate: num(q.vatRate),
    netAmount: num(q.netAmount),
    vatAmount: num(q.vatAmount),
    grossAmount: num(q.grossAmount),
    validUntil: q.validUntil,
    notes: q.notes,
    sentAt: q.sentAt,
    acceptedAt: q.acceptedAt,
    createdAt: q.createdAt,
    updatedAt: q.updatedAt,
    discount: qm.discount,
    items: q.items.map((i, idx) => ({
      costCode: i.costCode,
      description: i.description,
      quantity: i.quantity != null ? num(i.quantity) : null,
      unit: i.unit,
      unitRate: i.unitRate != null ? num(i.unitRate) : null,
      amount: num(i.amount),
      included: !qm.excluded.includes(idx),
    })),
  };
}

// Person, lead and deal ids from input must belong to this tenant.
async function linkedIdError(input: QuoteInput): Promise<string | null> {
  const { personId, leadId, dealId } = input;
  if (personId != null && !(await db.person.findFirst({ where: { id: personId, tenantId: TENANT_ID }, select: { id: true } }))) return "Személy nem található";
  if (leadId != null && !(await db.lead.findFirst({ where: { id: leadId, tenantId: TENANT_ID }, select: { id: true } }))) return "Lead nem található";
  if (dealId != null && !(await db.deal.findFirst({ where: { id: dealId, tenantId: TENANT_ID }, select: { id: true } }))) return "Üzlet nem található";
  return null;
}

export async function getQuotes(): Promise<QuoteListItem[]> {
  const denied = await requireCrmUser(TENANT_ID);
  if (denied) throw new Error(denied);
  const rows = await db.quote.findMany({
    where: { tenantId: TENANT_ID },
    include: { company: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((q) => ({
    id: q.id,
    quoteNumber: q.quoteNumber,
    title: q.title,
    status: q.status as QuoteStatus,
    companyId: q.companyId,
    companyName: q.company.name,
    grossAmount: num(q.grossAmount),
    currency: q.currency,
    validUntil: q.validUntil,
    // The date of the state it is in now: a rejected offer keeps its old acceptedAt.
    lastAt: (q.status === "accepted" ? q.acceptedAt : null) ?? (q.status === "draft" ? null : q.sentAt) ?? q.createdAt,
  }));
}

export async function getQuote(id: number): Promise<QuoteDTO | null> {
  const denied = await requireCrmUser(TENANT_ID);
  if (denied) throw new Error(denied);
  const q = await db.quote.findFirst({
    where: { id, tenantId: TENANT_ID },
    include: quoteInclude,
  });
  return q ? toDTO(q) : null;
}

export async function createQuote(
  input: QuoteInput,
): Promise<{ id: number } | { error: string }> {
  const denied = await requireCrmUser(TENANT_ID);
  if (denied) return { error: denied };
  const err = validateInput(input);
  if (err) return { error: err };

  const company = await db.company.findFirst({
    where: { id: input.companyId, tenantId: TENANT_ID },
    select: { id: true },
  });
  if (!company) return { error: "Cég nem található" };
  const linkErr = await linkedIdError(input);
  if (linkErr) return { error: linkErr };

  const year = new Date().getFullYear();
  const lines = prepareLines(input.lines);
  const totals = quoteTotals(lines, input.vatRate, input.discount);
  const { rows, meta } = splitLines(lines, input.discount, null);

  // Number is computed as max-for-year + 1, guarded by a unique (tenant, number)
  // index. Two concurrent creates can derive the same number → the loser hits a
  // P2002; recompute and retry rather than surfacing a generic failure.
  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await db.quote.findMany({
      where: { tenantId: TENANT_ID, quoteNumber: { startsWith: `AJ-${year}-` } },
      select: { quoteNumber: true },
    });
    const quoteNumber = nextQuoteNumber(existing.map((e) => e.quoteNumber), year);

    try {
      const created = await db.quote.create({
        data: {
          tenantId: TENANT_ID,
          companyId: input.companyId,
          personId: input.personId ?? null,
          leadId: input.leadId ?? null,
          dealId: input.dealId ?? null,
          quoteNumber,
          title: input.title.trim(),
          status: "draft",
          vatRate: input.vatRate,
          netAmount: totals.net,
          vatAmount: totals.vat,
          grossAmount: totals.gross,
          validUntil: input.validUntil ? new Date(input.validUntil) : null,
          notes: input.notes?.trim() || null,
          meta,
          items: { create: rows.map((l) => ({ ...l, tenantId: TENANT_ID })) },
        },
      });

      audit("quote", created.id, "create", null, { quoteNumber, title: created.title, grossAmount: totals.gross }, { tenantId: TENANT_ID });
      revalidatePath("/quotes");
      return { id: created.id };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") continue;
      throw e;
    }
  }
  return { error: "Az árajánlat sorszámának előállítása nem sikerült, próbáld újra" };
}

const FINAL_QUOTE = "Ez az ajánlat már az ügyfélnél van, nem módosítható és nem törölhető. Készíts új ajánlatot."; // PROPOSAL copy

export async function updateQuote(
  id: number,
  input: QuoteInput,
): Promise<{ success: true } | { error: string }> {
  const denied = await requireCrmUser(TENANT_ID);
  if (denied) return { error: denied };
  const err = validateInput(input);
  if (err) return { error: err };

  const existing = await db.quote.findFirst({
    where: { id, tenantId: TENANT_ID },
    select: { id: true, status: true, sentAt: true, acceptedAt: true, grossAmount: true, meta: true, template: true },
  });
  if (!existing) return { error: "Árajánlat nem található" };
  if (isFinalQuote(existing)) return { error: FINAL_QUOTE };
  const tplErr = templateQuoteEditError(existing.template, input);
  if (tplErr) return { error: tplErr };
  const linkErr = await linkedIdError(input);
  if (linkErr) return { error: linkErr };

  const lines = prepareLines(input.lines);
  const totals = quoteTotals(lines, input.vatRate, input.discount);
  const { rows, meta } = splitLines(lines, input.discount, existing.meta);

  // Replace line items wholesale inside a transaction — the items relation is the
  // source of truth and the totals are recomputed from it.
  const saved = await db.$transaction(async (tx) => {
    // It may have gone out since it was read; this also locks the row until we are done.
    const { count } = await tx.quote.updateMany({ where: { id, tenantId: TENANT_ID, ...OPEN_QUOTE }, data: { title: input.title.trim() } });
    if (count === 0) return false;
    await tx.quoteLineItem.deleteMany({ where: { quoteId: id } });
    await tx.quote.update({
      where: { id },
      data: {
        personId: input.personId ?? null,
        leadId: input.leadId ?? null,
        dealId: input.dealId ?? null,
        title: input.title.trim(),
        vatRate: input.vatRate,
        netAmount: totals.net,
        vatAmount: totals.vat,
        grossAmount: totals.gross,
        validUntil: input.validUntil ? new Date(input.validUntil) : null,
        notes: input.notes?.trim() || null,
        meta,
        items: { create: rows.map((l) => ({ ...l, tenantId: TENANT_ID })) },
      },
    });
    return true;
  });
  if (!saved) return { error: FINAL_QUOTE };

  audit("quote", id, "update", { grossAmount: num(existing.grossAmount) }, { grossAmount: totals.gross }, { tenantId: TENANT_ID });
  revalidatePath("/quotes");
  revalidatePath(`/quotes/${id}`);
  return { success: true };
}

export async function setQuoteStatus(
  id: number,
  status: QuoteStatus,
): Promise<{ success: true } | { error: string }> {
  const denied = await requireCrmUser(TENANT_ID);
  if (denied) return { error: denied };
  if (!QUOTE_STATUSES.includes(status)) return { error: "Ismeretlen állapot" };

  const existing = await db.quote.findFirst({
    where: { id, tenantId: TENANT_ID },
    select: { status: true, sentAt: true, acceptedAt: true },
  });
  if (!existing) return { error: "Árajánlat nem található" };

  // The send itself decides how "sending" ends, and what the customer has is not a draft any more.
  if (existing.status === "sending") return { error: "Az ajánlat küldése még folyamatban van, várd meg a végét." }; // PROPOSAL copy
  if (status === "draft" && isFinalQuote(existing)) return { error: FINAL_QUOTE };

  const now = new Date();
  // Only from the state just read: a send may have started since.
  const { count } = await db.quote.updateMany({
    where: { id, tenantId: TENANT_ID, status: existing.status, ...(status === "draft" ? OPEN_QUOTE : {}) },
    data: {
      status,
      // Stamp the milestone the first time it happens; keep the original date on re-entry.
      sentAt: status === "sent" && !existing.sentAt ? now : undefined,
      acceptedAt: status === "accepted" && !existing.acceptedAt ? now : undefined,
    },
  });
  if (count === 0) return { error: "Az ajánlat időközben változott, frissítsd az oldalt" };

  audit("quote", id, "update", { status: existing.status }, { status }, { tenantId: TENANT_ID });
  revalidatePath("/quotes");
  revalidatePath(`/quotes/${id}`);
  return { success: true };
}

/** Lightweight company typeahead for the "new quote" picker (name match, capped). */
export async function searchCompaniesForQuote(
  query: string,
): Promise<Array<{ id: number; name: string; city: string | null }>> {
  const denied = await requireCrmUser(TENANT_ID);
  if (denied) throw new Error(denied);
  const q = query.trim();
  if (q.length < 1) return [];
  return db.company.findMany({
    where: { tenantId: TENANT_ID, deletedAt: null, name: { contains: q, mode: "insensitive" } },
    select: { id: true, name: true, city: true },
    orderBy: { name: "asc" },
    take: 8,
  });
}

export async function deleteQuote(id: number): Promise<{ success: true } | { error: string }> {
  const denied = await requireCrmUser(TENANT_ID);
  if (denied) return { error: denied };
  const existing = await db.quote.findFirst({
    where: { id, tenantId: TENANT_ID },
    select: { quoteNumber: true },
  });
  if (!existing) return { error: "Árajánlat nem található" };

  // Line items cascade on the FK.
  const { count } = await db.quote.deleteMany({ where: { id, tenantId: TENANT_ID, ...OPEN_QUOTE } });
  if (count === 0) return { error: FINAL_QUOTE };
  audit("quote", id, "delete", { quoteNumber: existing.quoteNumber }, null, { tenantId: TENANT_ID });
  revalidatePath("/quotes");
  return { success: true };
}
