import type { ReactNode } from "react";
import s from "./sheet.module.css";

/** The one white sheet of a page, from under the header to the bottom of the window. A band, a filter row and a table lie edge
 *  to edge; `pad` is for plain content, a form or an old screen. */
export function Sheet({ pad, narrow, children }: { pad?: boolean; /** A form: at most 720 wide. */ narrow?: boolean; children: ReactNode }) {
  return <div className={s.sheet} data-pad={pad || narrow || undefined} data-narrow={narrow || undefined}>{children}</div>;
}
