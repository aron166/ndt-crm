import { Band } from "@/components/frame/Band";
import { BandPart } from "@/components/frame/BandPart";
import { DotDays, type DotDay } from "@/components/frame/DotDays";
import { Sum } from "@/components/frame/Sum";
import { moneyShort } from "@/lib/money";
import { StageLine, type Stage } from "./StageLine";
import s from "./stage-band.module.css";

/** The band over a list of money in stages (sales, jobs): what it is all worth, how it spreads, and what falls on which day. Every part filters the list. */
export function StageBand({ label, value, note, stages, stage, days, day }: {
  label: string; value: number; note: string;
  stages: Stage[]; stage: string | null;
  /** Left out where there is no room for them. */
  days?: DotDay[]; day: string | null;
}) {
  const left = "clamp(188px, 18cqi, 232px)", late = days?.find((d) => d.late)?.count ?? 0;
  return (
    <Band label={label} cols={days ? `${left} minmax(0, 1fr) clamp(284px, 33cqi, 404px)` : `${left} minmax(0, 1fr)`}>
      <BandPart title={label}>
        <div className={s.sum}><Sum value={moneyShort(value).replace(" Ft", "")} /><span className={s.note}>{note}</span></div>
      </BandPart>
      <BandPart><StageLine stages={stages} current={stage} /></BandPart>
      {days && (
        <BandPart tight phone={day != null}>
          <div className={s.next}>
            <h2 className={s.title}>Next steps</h2>
            <div className={s.late} data-late={late > 0 || undefined}><Sum value={String(late)} unit="late" /></div>
            <div className={s.days}><DotDays label="Next steps by day" days={days} current={day} /></div>
          </div>
        </BandPart>
      )}
    </Band>
  );
}
