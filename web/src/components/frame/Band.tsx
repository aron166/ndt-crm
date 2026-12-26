import type { CSSProperties, ReactNode } from "react";
import s from "./band.module.css";

/** The dark instrument panel on top of a sheet: the first answer of a screen. Its children are <BandPart>s with a hairline between
 *  them. Everything on it reads the dark side of the tokens, so `btn primary` is the white button here and `btn` the quiet one. */
export function Band({ cols = "minmax(0, 1fr) clamp(300px, 36.7cqi, 320px)", label, children }: {
  /** grid-template-columns of the parts while there is room; narrower than 760 (a tablet) they go under each other. Without it the line between them goes on in <Columns>. */
  cols?: string;
  label?: string;
  children: ReactNode;
}) {
  return (
    <section className={s.band} aria-label={label}>
      <div data-dark className={s.in} style={{ "--cols": cols } as CSSProperties}>{children}</div>
    </section>
  );
}
