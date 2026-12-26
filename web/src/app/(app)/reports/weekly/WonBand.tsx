import { Band } from "@/components/frame/Band";
import { BandPart } from "@/components/frame/BandPart";
import { DotDays } from "@/components/frame/DotDays";
import { Sum } from "@/components/frame/Sum";
import { moneyShort } from "@/lib/money";
import { wonDays, wonOf } from "@/lib/reports/compare";
import type { WeeklyReport } from "@/lib/reports/weekly";
import s from "./won-band.module.css";

/** The first answer of the report: what was won, whether that is more than before, and when. */
export function WonBand({ now, before, days }: { now: WeeklyReport; before: WeeklyReport; days: number }) {
  const won = wonOf(now, before, days);
  return (
    <Band label="Won" cols="clamp(260px, 28cqi, 340px) minmax(0, 1fr)">
      <BandPart title={`Won in the last ${days} days, net`}>
        <Sum value={moneyShort(won.value).replace(" Ft", "")} />
        <p className={s.change}>{won.change}</p>
      </BandPart>
      <BandPart title={won.count === 1 ? "1 opportunity" : `${won.count} opportunities`}>
        <DotDays label={`Won by ${days > 7 ? "week" : "day"}`} days={wonDays(now.wonAt, days, now.to)} />
      </BandPart>
    </Band>
  );
}
