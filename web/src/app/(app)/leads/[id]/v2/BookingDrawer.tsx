"use client";

import { Drawer, DrawerHeader } from "@astryxdesign/core/Drawer";
import type { Visit } from "@/lib/leads/next-move";
import type { BookingKind } from "@/lib/booking/priority";
import { BookingPanel } from "../booking/BookingPanel";
import s from "./lead2.module.css";

// The one place a time is booked. Full screen on the phone (Drawer option), a right sheet on desktop.
export function BookingDrawer({ open, kind, leadId, workId, leadOpen, openFor, kinds, eventFor, onClose, onBooked }: {
  open: boolean;
  kind: BookingKind;
  leadId: number;
  /** The visit is for this job, not for the sale. */
  workId?: number;
  leadOpen: boolean;
  /** The open visits of a kind: the one a booking takes the place of, and those that stay. */
  openFor: (kind: BookingKind, now: number) => { old: Visit | null; keep: number[] };
  kinds: readonly BookingKind[];
  /** The stage step a booking of this kind is. */
  eventFor: (kind: BookingKind) => string | undefined;
  onClose: () => void;
  onBooked: (kind: BookingKind, taskId: number) => void;
}) {
  return (
    <Drawer isOpen={open} onOpenChange={(o) => !o && onClose()} label="Book a time" width={720} experimental={{ isFullWidthOnMobile: true }}>
      <DrawerHeader title="Book a time" onOpenChange={(o) => !o && onClose()} />
      <div className={s.sheet}>
        {open && <BookingPanel embedded key={kind} leadId={leadId} workId={workId} leadOpen={leadOpen} openFor={openFor} kinds={kinds} eventFor={eventFor} initialKind={kind} onBooked={onBooked} />}
      </div>
    </Drawer>
  );
}
