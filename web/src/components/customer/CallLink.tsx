"use client";

import { Phone } from "lucide-react";
import { telHref } from "@/lib/phone";

/** The white button of a band: a real tel: link, so a phone dials. `onCall` opens what belongs to the call beside it. */
export function CallLink({ phone, onCall, icon }: { phone: string; onCall?: () => void; /** A square with the icon alone, beside another button. */ icon?: boolean }) {
  const href = telHref(phone);
  if (!href) return null;
  return (
    <a
      href={href} className={icon ? "btn icon" : "btn primary"} aria-label={icon ? `Call ${phone}` : undefined}
      onClick={(e) => {
        if (!onCall) return;
        // A desktop browser has nothing to dial with: there it only opens the call.
        if (!window.matchMedia("(pointer: coarse)").matches) e.preventDefault();
        onCall();
      }}
    >
      <Phone aria-hidden />{!icon && `Call ${phone}`}
    </a>
  );
}
