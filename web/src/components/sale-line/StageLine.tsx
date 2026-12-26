import type { CSSProperties } from "react";
import s from "./stage-line.module.css";

export interface Stage { key: string; label: string; /** Moves it there; it asks first. */ onPick?: () => void }

/** Across the bottom of a band: what is behind (thin), where it stands (thick, in its colour), what is still to come (dots).
 *  An ended one (lost, cancelled) is one stage over the whole width. */
export function StageLine({ label, stages, current, colour, complete }: {
  /** For a screen reader: "Stage". */
  label: string;
  stages: Stage[];
  current: string;
  /** Of the current stage: "var(--ui-stage-new)". */
  colour: string;
  /** The last stage is reached: nothing is waited for any more. */
  complete?: boolean;
}) {
  const at = stages.findIndex((x) => x.key === current);
  return (
    <ol className={s.line} aria-label={label} style={{ "--n": stages.length, "--c": colour } as CSSProperties}>
      {stages.map((x, i) => {
        const here = i === at;
        return (
          <li key={x.key} data-s={here ? "here" : i < at ? "past" : "next"} aria-current={here && !complete ? "step" : undefined}>
            {x.onPick && !here ? <button type="button" title={`Move to ${x.label}`} onClick={x.onPick}><span>{x.label}</span></button> : <span>{x.label}</span>}
          </li>
        );
      })}
    </ol>
  );
}
