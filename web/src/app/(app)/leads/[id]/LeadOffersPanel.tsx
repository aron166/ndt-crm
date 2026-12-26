import { Papers } from "@/components/customer/Papers";
import t from "@/components/customer/record.module.css";
import { DOCUMENT_TITLE, type DocumentKind } from "@/lib/documents/document";
import { en } from "@/lib/en";
import { money } from "@/lib/money";
import { OFFER_TEMPLATE_LABEL, type OfferTemplate } from "@/lib/offers/offer";
import { quoteStatusLabel } from "@/lib/quotes/status";
import { shortDate } from "@/lib/short-date";
import { TakeBack } from "./TakeBack";

export interface LeadOffer {
  id: number; quoteNumber: string; template: string | null; status: string; netAmount: number | null; createdAt: string | Date;
  /** A job was made from it: it stays as it is. */ hasJob?: boolean;
}
export interface LeadDocumentRow { id: number; kind: string; number: string; createdAt: string | Date }

/** The papers of the deal, to open again. What to do with them is the main button at the top. */
export function LeadOffersPanel({ leadId, offers, documents, open }: { /** Its sale is still open: an offer can be taken back. */ open?: boolean; leadId: number; offers: LeadOffer[]; documents: LeadDocumentRow[] }) {
  if (offers.length + documents.length === 0) return <p className={t.muted}>None yet.</p>;
  const now = new Date(), day = (d: string | Date) => shortDate(new Date(d), now);
  return (
    <Papers rows={[
      ...offers.map((o) => ({
        key: `o${o.id}`, href: `/leads/${leadId}/offers/${o.id}/pdf`, title: en(OFFER_TEMPLATE_LABEL[o.template as OfferTemplate] ?? "Offer"), number: o.quoteNumber,
        status: en(quoteStatusLabel(o.status)), date: day(o.createdAt), sum: o.netAmount == null ? null : o.netAmount === 0 ? "Free" : money(o.netAmount),
        more: open && !o.hasJob && ["draft", "sent", "accepted"].includes(o.status) && <TakeBack id={o.id} draft={o.status === "draft"} number={o.quoteNumber} />,
      })),
      ...documents.map((d) => ({ key: `d${d.id}`, href: `/leads/${leadId}/documents/${d.id}/pdf`, title: en(DOCUMENT_TITLE[d.kind as DocumentKind] ?? d.kind), number: d.number, date: day(d.createdAt) })),
    ]} />
  );
}
