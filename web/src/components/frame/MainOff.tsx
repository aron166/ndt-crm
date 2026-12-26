import type { ReactNode } from "react";
import { Plus, type LucideIcon } from "lucide-react";

/** The main button of a page that is still loading, off: a window opened from here would go with the loading page, and what was typed in it. */
export function MainOff({ icon: Icon = Plus, children }: { icon?: LucideIcon; children: ReactNode }) {
  return <button type="button" className="btn primary" disabled><Icon aria-hidden /><span>{children}</span></button>;
}
