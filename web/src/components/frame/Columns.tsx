import type { CSSProperties, ReactNode } from "react";
import s from "./columns.module.css";

/** Main column and side column with one hairline between them: a record page (320), the dashboard (440). Each holds <Section>s.
 *  The side narrows to 300, then goes under the main column. */
export function Columns({ side, sideWidth = 320, label, children }: { side: ReactNode; sideWidth?: number; /** Names the side for a screen reader. */ label: string; children: ReactNode }) {
  return (
    <div className={s.cols} style={{ "--side": `${sideWidth}px` } as CSSProperties}>
      <div className={s.main}>{children}</div>
      <aside className={s.side} aria-label={label}>{side}</aside>
    </div>
  );
}
