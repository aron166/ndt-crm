import { Band } from "@/components/frame/Band";
import { BandPart } from "@/components/frame/BandPart";
import { RankRows } from "@/components/frame/RankRows";
import { moneyShort } from "@/lib/money";
import { CountFirst } from "../CountFirst";
import type { PastRow } from "./past";

const SHOWN = 3;

/** Who has not heard from us this year, and what those bought before: the first to call are the ones worth most. */
export function PastBand({ waiting, all, href, on }: { waiting: PastRow[]; /** How many past customers there are. */ all: number; href: string; on: boolean }) {
  const sum = waiting.reduce((n, r) => n + (r.bought ?? 0), 0);
  const most = waiting.filter((r) => (r.bought ?? 0) > 0).sort((a, b) => b.bought! - a.bought!).slice(0, SHOWN);
  return (
    <Band label="Not called this year" cols="clamp(236px, 25cqi, 300px) minmax(0, 1fr)">
      <CountFirst
        title="Not called this year" count={waiting.length} of={`of ${all.toLocaleString("en-GB")}`} href={href} on={on}
        sub={waiting.length === 0 ? "Everyone has been called" : sum > 0 ? `They bought for ${moneyShort(sum)}, net` : "No prices known"}
      />
      <BandPart title={most.length > 0 ? "Bought the most" : undefined} phone={false}>
        {most.length > 0 && <RankRows tone="accepted" rows={most.map((r) => ({ key: r.id, href: `/companies/${r.id}`, name: r.name, share: r.bought! / most[0].bought!, mid: r.lastYear, end: moneyShort(r.bought!) }))} />}
      </BandPart>
    </Band>
  );
}
