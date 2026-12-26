import { isFree, isFinished, PLACES, PLACE_LABEL, placeLabel, placeOf, type WorkFacts } from "@/lib/work/work";
import { StageLine } from "./StageLine";

/** How far a job is, across its band. A free one ends when it is done; a cancelled one is one line: why. */
export function WorkStages({ facts, reason }: { facts: WorkFacts; reason: string | null }) {
  const place = placeOf(facts);
  if (place === "cancelled") return <StageLine label="How far it is" colour="var(--ui-stage-lost)" current="cancelled" complete stages={[{ key: "cancelled", label: reason ? `Cancelled: ${reason}` : PLACE_LABEL.cancelled }]} />;
  const places = isFree(facts) ? PLACES.filter((p) => p !== "invoiced" && p !== "paid") : PLACES;
  return (
    <StageLine label="How far it is" colour="var(--ui-stage-accepted)" current={place} complete={isFinished(facts)}
      stages={places.map((p) => ({ key: p, label: p === place ? placeLabel(facts) : PLACE_LABEL[p] }))} />
  );
}
