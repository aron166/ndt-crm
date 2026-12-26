"use client";

import { Button as AButton } from "@astryxdesign/core/Button";
import { useToast } from "@astryxdesign/core/Toast";
import { logLeadCall } from "@/app/actions/leads";

/** The drawer already booked the time: only the call is left to log. A failed log is retried with the same task, never booked again. */
export function useBookedCall(leadId: number, onLogged: () => void) {
  const toast = useToast();
  return function log(taskId: number, note: string) {
    const fail = () => toast({
      body: "Booked, but the call could not be saved", type: "error", autoHideDuration: 15000,
      endContent: <AButton variant="ghost" size="sm" label="Save again" onClick={() => log(taskId, note)} />,
    });
    logLeadCall(leadId, { outcome: "meeting_booked", note, existingBookingTaskId: taskId }).then((res) => { if ("error" in res) fail(); else onLogged(); }).catch(fail);
  };
}
