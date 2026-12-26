"use client";

import { Phone } from "lucide-react";
import { telHref } from "@/lib/phone";

/** The white button of a band: a real tel: link, so a phone dials. `onCall` opens what belongs to the call beside it. */
export function CallLink({ phone, onCall }: { phone: string; onCall?: () => void }) {
  const href = telHref(phone);
  if (!href) return null;
  return (
    <a
      href={href} className="btn primary" aria-label={`Call ${phone}`}
      onClick={(e) => {
        if (!onCall) return;
        // A desktop browser has nothing to dial with: there it only opens the call.
        if (!window.matchMedia("(pointer: coarse)").matches) e.preventDefault();
        onCall();
      }}
    >
      <Phone aria-hidden /><span>Call <span>{phone}</span></span>
    </a>
  );
}
