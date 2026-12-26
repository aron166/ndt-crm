import { KINDS, KIND_LABEL, type Kind } from "@/lib/leads/kinds";
import { StageLine } from "./StageLine";

/** How far a sale is, across its band. A stage it may move to is a button. A lost one is one line: why. */
export function SaleStages({ kind, ended, targets }: { kind: Kind; ended?: string | null; targets: { kind: Kind; onPick: () => void }[] }) {
  if (kind === "lost") return <StageLine label="Stage" colour="var(--ui-stage-lost)" current="lost" complete stages={[{ key: "lost", label: ended ?? KIND_LABEL.lost }]} />;
  return (
    <StageLine label="Stage" colour={`var(--ui-stage-${kind})`} current={kind} complete={kind === "accepted"}
      stages={KINDS.map((k) => ({ key: k, label: KIND_LABEL[k], onPick: targets.find((t) => t.kind === k)?.onPick }))} />
  );
}
