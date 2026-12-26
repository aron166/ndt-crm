"use client";

import { useRouter } from "next/navigation";
import { Phone } from "lucide-react";

/** Dials, and opens the lead beside the table where the result is logged. No preventDefault: the tel: link must still fire. */
export function CallCell({ tel, name, href }: { tel: string; name: string; href: string }) {
  const router = useRouter();
  return (
    <a href={tel} className="btn sm icon" aria-label={`Call ${name}`} title={tel.slice(4)}
      onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey) router.push(`${href}&mode=call`, { scroll: false }); }}>
      <Phone aria-hidden />
    </a>
  );
}
