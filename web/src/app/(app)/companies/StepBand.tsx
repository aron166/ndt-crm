import Link from "next/link";
import { Band } from "@/components/frame/Band";
import { BandPart } from "@/components/frame/BandPart";
import { CountFirst } from "./CountFirst";
import { STEP_KEYS, STEP_LABEL, type StepKey } from "./steps";
import s from "./count-band.module.css";

const REST = STEP_KEYS.filter((k) => k !== "late");

/** Who has been let down and who has nothing planned. One line as long as all the companies; every part filters the list to exactly what it counts. */
export function StepBand({ counts, oldest, current, href }: { counts: Record<StepKey, number>; /** The one that is late the longest. */ oldest: string | null; current: StepKey | null; href: (step: StepKey | null) => string }) {
  const to = (k: StepKey) => href(k === current ? null : k);
  return (
    <Band label="Next steps" cols="clamp(236px, 25cqi, 300px) minmax(0, 1fr)">
      <CountFirst title={STEP_LABEL.late} count={counts.late} sub={oldest ?? "Nobody waits for us"} href={to("late")} on={current === "late"} late />
      <BandPart>
        <nav className={s.parts} aria-label="Next steps">
          <span className={s.line} aria-hidden>
            {STEP_KEYS.filter((k) => counts[k] > 0).map((k) => <i key={k} data-step={k} data-off={(current != null && k !== current) || undefined} style={{ flexGrow: counts[k] }} />)}
          </span>
          {REST.map((k) => (
            <Link key={k} href={to(k)} scroll={false} className={s.part} data-step={k} data-empty={counts[k] === 0 || undefined} aria-current={k === current ? "true" : undefined}>
              <span className={s.name}>{STEP_LABEL[k]}</span>
              <span className={s.count}>{counts[k].toLocaleString("en-GB")}</span>
            </Link>
          ))}
        </nav>
      </BandPart>
    </Band>
  );
}
