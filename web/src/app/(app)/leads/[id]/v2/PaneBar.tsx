import Link from "next/link";
import { Maximize2, X } from "lucide-react";
import s from "./pane.module.css";

/** The header of an opportunity beside the list: its own page, what can be done with it, and the way out. */
export function PaneBar({ leadId, closeHref, children }: { leadId: number; closeHref: string; children: React.ReactNode }) {
  return (
    <div data-dark className={s.bar}>
      <Link href={`/leads/${leadId}`} className="btn ghost sm"><Maximize2 aria-hidden />Full page</Link>
      <div className={s.actions}>{children}</div>
      <Link href={closeHref} scroll={false} className="btn ghost icon" aria-label="Close"><X aria-hidden /></Link>
    </div>
  );
}
