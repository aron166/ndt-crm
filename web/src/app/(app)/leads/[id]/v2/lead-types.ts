import type { DealFacts } from "@/lib/leads/next-move";
import type { AnswerSources, QualificationQuestion, QuestionSet } from "@/lib/leads/qualification";
import type { ScriptVariant } from "@/lib/leads/scripts";
import type { LeadStatusDef } from "@/lib/leads/statuses";
import type { TimelineInput } from "@/lib/leads/timeline";
import type { PersonOn } from "@/lib/opportunities/people";
import type { CustomerMoney } from "@/lib/work/customer-money";
import type { Colleague } from "./People";
import type { OpenTask } from "./Tasks";

type When = string | Date;
export interface Row { label: string; value: string; /** Said when it is pointed at. */ hint?: string; /** Tapped, it dials or writes. */ href?: string }

export interface Interaction {
  id: number; type: string | null; direction: string | null; notes: string | null; outcome: string | null; occurredAt: When; leadId?: number | null;
  person: { id: number; firstName: string | null; lastName: string | null } | null;
  user?: { name: string } | null;
  autoConfidence: number | null; supersedesInteractionId?: number | null;
}

export interface Lead {
  id: number; status: string | null; message: string | null; lostReason: string | null; outcome: string; assignedToId: number | null; estimatedValue: number | null;
  receivedDate: When | null; createdAt: When; convertedDealId: number | null; customFields: Record<string, unknown> | null; offerType?: string | null; intent?: string | null;
  companyId: number | null; campaign: string | null; source: string | null; sourceApp: string | null; subject: string | null; serviceInterest: string | null; tier: string | null;
  nextAction: string | null; nextDue: When | null; recallDate?: When | null; recallReason?: string | null; attempts: number;
  company: { id: number; name: string; city: string | null; website: string | null } | null;
  contact: {
    id: number; role: string | null; email: string | null; phone: string | null;
    person: { id: number; firstName: string | null; lastName: string | null; email: string | null; phone: string | null } | null;
  } | null;
}

export interface LeadProps {
  lead: Lead;
  /** Who is signed in: the script introduces them. */
  caller?: string | null;
  /** Set when the lead is open beside the table: where the table is without it. */
  closeHref?: string;
  /** The customer's people on this opportunity, the main contact first; and who else works there. */
  people?: PersonOn[];
  colleagues?: Colleague[];
  /** What the company owes us and has paid, from its jobs. */
  money?: CustomerMoney | null;
  firstContactMin: number | null;
  interactions: Interaction[];
  auditEntries: { id: number; action: string; occurredAt: When; changes: unknown }[];
  edits?: TimelineInput["edits"];
  statusHistory: TimelineInput["statusHistory"];
  datedTasks: TimelineInput["tasks"];
  offers: TimelineInput["offers"];
  documents: TimelineInput["documents"];
  statuses: LeadStatusDef[];
  users: { id: number; name: string }[];
  /** Everyone who works or worked here: names on old edits. */
  everyone: { id: number; name: string }[];
  openTasks: OpenTask[];
  questions: QualificationQuestion[];
  qualification: Record<string, string>;
  answerSources: AnswerSources;
  questionSets: QuestionSet[];
  scriptVariants: ScriptVariant[];
  callTypeCounts: { callType: string | null; count: number }[];
  offersPanel: React.ReactNode;
  /** Accepted: the price of what they said yes to. */
  agreed?: number | null;
  keyFacts: Row[];
  leadOpen: boolean;
  deal: DealFacts;
  /** The question on top while the reply waits for a check. */
  check?: React.ReactNode;
  /** The jobs that came of it, one line each. What is done, invoiced and paid is said there and only there. */
  jobs?: React.ReactNode;
  /** The fields this business added; nothing when it added none. */
  own?: React.ReactNode;
  /** It is lost: what we do next with this customer. */
  next?: React.ReactNode;
}
