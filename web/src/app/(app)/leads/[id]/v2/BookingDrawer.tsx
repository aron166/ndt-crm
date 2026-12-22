"use client";

import { Drawer, DrawerHeader } from "@astryxdesign/core/Drawer";
import type { BookingKind } from "@/lib/booking/priority";
import { BookingPanel } from "../booking/BookingPanel";
import s from "./lead2.module.css";

// The one place a time is booked. Full screen on the phone (Drawer option), a right sheet on desktop.
export function BookingDrawer({ open, kind, leadId, leadOpen, replaceFor, missed, onClose, onBooked }: {
  open: boolean;
  kind: BookingKind;
  leadId: number;
  leadOpen: boolean;
  /** The open visit that a booking of this kind takes the place of. */
  replaceFor: (kind: BookingKind) => number | null;
  /** Open visits whose time has passed. */
  missed: number[];
  onClose: () => void;
  onBooked: (kind: BookingKind, taskId: number) => void;
}) {
  return (
    <Drawer isOpen={open} onOpenChange={(o) => !o && onClose()} label="Időpont foglalása" width={720} experimental={{ isFullWidthOnMobile: true }}>
      <DrawerHeader title={/* PROPOSAL copy */ "Időpont foglalása"} onOpenChange={(o) => !o && onClose()} />
      <div className={s.sheet}>
        {open && <BookingPanel embedded key={kind} leadId={leadId} leadOpen={leadOpen} replaceFor={replaceFor} missed={missed} initialKind={kind} onBooked={onBooked} />}
      </div>
    </Drawer>
  );
}
