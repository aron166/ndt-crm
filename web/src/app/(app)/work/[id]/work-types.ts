type When = string | Date;

export interface WorkView {
  id: number; title: string; leadId: number; leadTitle: string | null; leadOpen: boolean;
  company: { id: number; name: string; city: string | null } | null;
  person: { id: number; firstName: string; lastName: string } | null;
  ownerId: number | null; phone: string | null; email: string | null;
  acceptedAt: When; acceptedVia: string; acceptedNote: string | null; acceptedBy: string | null;
  invoiceNumber: string | null; cancelReason: string | null;
  quote: { id: number; quoteNumber: string } | null;
  documents: { id: number; kind: string; number: string; createdAt: When }[];
  /** Signed papers as a photo or a PDF. */
  papers: { id: number; name: string; at: When }[];
  events: { id: number; event: string; note: string | null; at: When; by: string | null }[];
  visits: { id: number; at: number }[];
  site: string | null;
}
