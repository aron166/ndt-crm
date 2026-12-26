"use client";

import { useRouter } from "next/navigation";
import { Phone } from "lucide-react";
import { telHref } from "@/lib/phone";

/** The call of a row. It dials, and `behind` is the page that waits behind the dialler, or what happens there. No preventDefault: the
 *  tel: link must still fire. */
export function CallIcon({ phone, name, behind }: { phone: string | null; name: string; behind?: string | (() => void) }) {
  const router = useRouter();
  const tel = telHref(phone);
  if (!tel) return null;
  return (
    <a href={tel} className="btn sm icon" aria-label={`Call ${name}`} title={`Call ${phone}`}
      onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || !behind) return; if (typeof behind === "string") router.push(behind); else behind(); }}>
      <Phone aria-hidden />
    </a>
  );
}
