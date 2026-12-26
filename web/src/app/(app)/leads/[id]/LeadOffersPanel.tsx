import { OFFER_TEMPLATE_LABEL, type OfferTemplate } from "@/lib/offers/offer";
import { DOCUMENT_TITLE, type DocumentKind } from "@/lib/documents/document";
import { formatDateTime } from "@/lib/utils";
import { quoteStatusLabel } from "@/lib/quotes/status";
import s from "./v2/lead2.module.css";
import { en } from "@/lib/en";
import { TakeBack } from "./TakeBack";

export interface LeadOffer {
  id: number; quoteNumber: string; template: string | null; status: string; netAmount: number | null; createdAt: string | Date;
  /** A job was made from it: it stays as it is. */ hasJob?: boolean;
}
export interface LeadDocumentRow { id: number; kind: string; number: string; createdAt: string | Date }

const HUF = new Intl.NumberFormat("en-GB");

/** The papers of the deal, to open again. What to do with them is the main button at the top. */
export function LeadOffersPanel({ leadId, offers, documents, open }: { /** Its sale is still open: an offer can be taken back. */ open?: boolean; leadId: number; offers: LeadOffer[]; documents: LeadDocumentRow[] }) {
  if (offers.length + documents.length === 0) return <p className={s.muted}>No offers yet.</p>;
  const row = (key: string, href: string, title: string, facts: (string | null)[], more?: React.ReactNode) => (
    <li key={key} className={s.paper}>
      <span className={s.paperMain}>
        <strong>{title}</strong>
        <span className={s.last}>{facts.filter(Boolean).join(" · ")}</span>
      </span>
      <a href={href} target="_blank" rel="noreferrer" className={s.link} aria-label={`PDF: ${title}`}>PDF</a>
      {more}
    </li>
  );
  return (
    <ul className={s.papers}>
      {offers.map((o) => row(`o${o.id}`, `/leads/${leadId}/offers/${o.id}/pdf`, en(OFFER_TEMPLATE_LABEL[o.template as OfferTemplate] ?? o.quoteNumber), [
        en(quoteStatusLabel(o.status)), o.netAmount ? `net ${HUF.format(o.netAmount)} Ft` : null, o.quoteNumber, formatDateTime(o.createdAt),
      ], open && !o.hasJob && ["draft", "sent", "accepted"].includes(o.status) && <TakeBack id={o.id} draft={o.status === "draft"} number={o.quoteNumber} />))}
      {documents.map((d) => row(`d${d.id}`, `/leads/${leadId}/documents/${d.id}/pdf`, en(DOCUMENT_TITLE[d.kind as DocumentKind] ?? d.kind), [d.number, formatDateTime(d.createdAt)]))}
    </ul>
  );
}
