"use server";

import { db } from "@/lib/db";
import { familyFirst } from "@/lib/utils";
import type { QuoteDiscount } from "@/lib/quotes/calc";
import { readQuoteMeta } from "@/lib/quotes/document";
import type { QuoteStatus } from "@/lib/quotes/status";
import { doNotCallIds } from "@/lib/leads/do-not-call";
import { leadPhone } from "@/lib/leads/lead-phone";
import { MAIN_PERSON, withMain } from "@/lib/opportunities/main-contact";
import { pastRounds } from "@/lib/opportunities/standing";
import { firstPhone } from "@/lib/phone";
import { requireCrmUser } from "@/lib/actor";
import { currentTenantId } from "@/lib/access/current";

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
  /** null = for a private person: the name is theirs then. */
  companyId: number | null;
  companyName: string;
  personId: number | null;
  personName: string | null;
  leadId: number | null;
  dealId: number | null;
  /** null = built by hand, before offers were made on an opportunity. */
  template: string | null;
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
  /** The opportunity it was made on; null = an old one built by hand, with its own page. */
  leadId: number | null;
  /** null = for a private person: the name is theirs then. */
  companyId: number | null;
  companyName: string;
  /** Money inside the app is net; gross stands on the offer itself. */
  netAmount: number;
  currency: string;
  validUntil: Date | null;
  /** How the opportunity stands it was made for: open, won or lost. Null: made for none. */
  outcome: string | null;
  /** Made before that sale was lost and opened again: refused with it. */
  pastRound: boolean;
  /** When it last changed state: accepted, sent, or made. */
  lastAt: Date;
  /** Who to call about it. Null: no number, or we must not call them now. */
  phone: string | null;
  /** The job that was made from it. */
  workId: number | null;
}

const num = (v: unknown): number => (v == null ? 0 : Number(v));

function personName(p: { firstName: string; lastName: string } | null): string | null {
  return familyFirst(p);
}

const quoteInclude = {
  company: { select: { name: true } },
  person: { select: { firstName: true, lastName: true } },
  items: { orderBy: { position: "asc" } },
} as const;

function toDTO(q: {
  id: number; companyId: number | null; company: { name: string } | null;
  personId: number | null; person: { firstName: string; lastName: string } | null;
  leadId: number | null; dealId: number | null; template: string | null; quoteNumber: string; title: string;
  status: string; currency: string; vatRate: unknown; netAmount: unknown;
  vatAmount: unknown; grossAmount: unknown; validUntil: Date | null; notes: string | null; meta: unknown;
  sentAt: Date | null; acceptedAt: Date | null; createdAt: Date; updatedAt: Date;
  items: Array<{ costCode: string | null; description: string; quantity: unknown; unit: string | null; unitRate: unknown; amount: unknown }>;
}): QuoteDTO {
  const qm = readQuoteMeta(q.meta);
  return {
    id: q.id,
    companyId: q.companyId,
    companyName: q.company?.name ?? personName(q.person) ?? "Private person",
    personId: q.personId,
    personName: personName(q.person),
    leadId: q.leadId,
    dealId: q.dealId,
    template: q.template,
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

export async function getQuotes(): Promise<QuoteListItem[]> {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) throw new Error(denied);
  const [rows, silent] = await Promise.all([db.quote.findMany({
    where: { tenantId },
    include: {
      company: { select: { name: true } }, person: { select: { firstName: true, lastName: true, phone: true } }, work: { select: { id: true } },
      lead: { select: { outcome: true, sourceApp: true, customFields: true, people: MAIN_PERSON, contact: { select: { phone: true, person: { select: { phone: true } } } } } },
    },
    orderBy: { createdAt: "desc" },
  }), doNotCallIds(tenantId)]);
  const isPast = await pastRounds(tenantId, rows.filter((q) => q.status === "sent"));
  return rows.map((q) => ({
    id: q.id,
    quoteNumber: q.quoteNumber,
    title: q.title,
    status: q.status as QuoteStatus,
    leadId: q.template ? q.leadId : null,
    companyId: q.companyId,
    companyName: q.company?.name ?? personName(q.person) ?? "Private person",
    netAmount: num(q.netAmount),
    currency: q.currency,
    validUntil: q.validUntil,
    outcome: q.lead?.outcome ?? null,
    pastRound: isPast(q),
    // The date of the state it is in now: a rejected offer keeps its old acceptedAt.
    lastAt: (q.status === "accepted" ? q.acceptedAt : null) ?? (q.status === "draft" ? null : q.sentAt) ?? q.createdAt,
    phone: q.leadId != null && silent.includes(q.leadId) ? null : (q.lead && leadPhone(withMain(q.lead))) ?? firstPhone(q.person?.phone),
    workId: q.work?.id ?? null,
  }));
}

export async function getQuote(id: number): Promise<QuoteDTO | null> {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) throw new Error(denied);
  const q = await db.quote.findFirst({
    where: { id, tenantId },
    include: quoteInclude,
  });
  return q ? toDTO(q) : null;
}
