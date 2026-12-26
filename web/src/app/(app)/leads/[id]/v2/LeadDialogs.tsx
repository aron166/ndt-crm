"use client";

import { LeadMoveDialog } from "@/components/LeadMoveDialog";
import { SendEmailModal } from "@/components/SendEmailModal";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { KIND_LABEL, kindOf, type Kind } from "@/lib/leads/kinds";
import { bookingEvent, bookingFor, bookingKinds, openVisits, type DealFacts } from "@/lib/leads/next-move";
import type { ScriptVariant } from "@/lib/leads/scripts";
import type { LeadStatusDef } from "@/lib/leads/statuses";
import { CallOutcomeModal } from "../../CallOutcomeModal";
import { LeadEditModal } from "../LeadEditModal";
import { PauseDialog } from "../PauseDialog";
import { ScheduleCallDialog } from "../ScheduleCallDialog";
import { BookingDrawer } from "./BookingDrawer";
import type { Lead } from "./lead-types";
import type { LeadState } from "./useLead";

/** Every window of the page of an opportunity. */
export function LeadDialogs({ x, lead, name, personName, email, deal, leadOpen, targets, statuses, scriptVariants }: {
  x: LeadState; lead: Lead; name: string; personName: string | null; email: string | null; deal: DealFacts; leadOpen: boolean;
  targets: { kind: Kind; onPick: () => void }[]; statuses: LeadStatusDef[]; scriptVariants: ScriptVariant[];
}) {
  const { status, booking } = x, close = () => x.setOpen(null);
  return (
    <>
      <Dialog open={x.open === "stage"} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader><DialogTitle>Change stage</DialogTitle></DialogHeader>
          <div className="flex flex-col gap-2">
            {targets.map((t) => <button key={t.kind} type="button" className="btn" onClick={() => { close(); t.onPick(); }}>{KIND_LABEL[t.kind]}</button>)}
          </div>
        </DialogContent>
      </Dialog>
      {x.moveTarget && (
        <LeadMoveDialog leadId={lead.id} from={status} target={x.moveTarget} targetLabel={KIND_LABEL[kindOf({ status: x.moveTarget })]}
          onClose={() => x.setMoveTarget(null)} onMoved={() => { x.setMoveTarget(null); x.refresh(); }} />
      )}
      <BookingDrawer
        open={booking !== null} kind={booking?.kind ?? "single_machine_demo"} leadId={lead.id} leadOpen={leadOpen}
        openFor={(kind, now) => openVisits(status, kind, deal, now)}
        kinds={bookingKinds(booking ?? {}, x.calling != null)}
        eventFor={(kind) => (booking ? bookingEvent(booking, kind, x.calling != null) : undefined)}
        onClose={() => x.setBooking(null)} onBooked={x.booked}
      />
      <ScheduleCallDialog leadId={lead.id} open={x.open === "schedule"} onOpenChange={(o) => x.setOpen(o ? "schedule" : null)} onSaved={(note) => { x.say({ note }); x.refresh(); }} />
      {x.open === "pause" && <PauseDialog leadId={lead.id} onClose={close} onSaved={() => { close(); x.refresh(); }} />}
      <SendEmailModal open={x.open === "email"} onClose={close} companyId={lead.companyId} personId={lead.contact?.person?.id ?? null} defaultTo={email ?? undefined} contextLabel={name} />
      {/* Only to correct a call the machine parsed; a call of our own is logged on the page. */}
      <CallOutcomeModal
        open={x.correcting !== null} onClose={() => x.setCorrecting(null)} leadId={lead.id} stage={status}
        title={[personName, lead.company?.name].filter(Boolean).join(", ") || null}
        stageDescription={statuses.find((d) => d.key === status)?.description ?? null}
        onLogged={() => { x.setCorrecting(null); x.refresh(); }} scriptVariants={scriptVariants} correctsInteractionId={x.correcting}
        onBook={(note) => { x.setCallNote(note); x.setCorrecting(null); x.setBooking(bookingFor(status)); }}
      />
      <LeadEditModal
        open={x.open === "edit"} onClose={close} onSaved={x.refresh}
        initial={{
          id: lead.id, subject: lead.subject, serviceInterest: lead.serviceInterest, source: lead.source, estimatedValue: lead.estimatedValue, message: lead.message,
          lostReason: lead.lostReason, companyId: lead.companyId, companyName: lead.company?.name ?? null, campaign: lead.campaign,
        }}
      />
    </>
  );
}
