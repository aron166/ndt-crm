import type { ReactNode } from "react";
import s from "./phone-bar.module.css";

/** Phones only: what is done most on a record, under the thumb and above the menu. Put it after the <Sheet>: it keeps its own
 *  height free at the end of the page. The first child takes the room, the others are squares. */
export function PhoneBar({ children }: { children: ReactNode }) {
  return <><div className={s.space} /><div className={s.bar} role="group" aria-label="Reach them">{children}</div></>;
}
