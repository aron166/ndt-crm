"use client";

import { useRouter } from "next/navigation";
import { Phone } from "lucide-react";
import s from "./table.module.css";

/** Dials, and opens the lead beside the table where the result is logged. No preventDefault: the tel: link must still fire. */
export function CallCell({ tel, name, href, late }: { tel: string; name: string; href: string; late: boolean }) {
  const router = useRouter();
  return (
    <a href={tel} className={s.call} data-late={late || undefined} aria-label={`Hívás: ${name}`} /* PROPOSAL copy */
      onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey) router.push(`${href}&mode=call`, { scroll: false }); }}>
      <Phone size={16} aria-hidden />
    </a>
  );
}
