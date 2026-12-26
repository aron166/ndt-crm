import { BandPart } from "@/components/frame/BandPart";
import { Sum } from "@/components/frame/Sum";
import t from "@/components/customer/record.module.css";
import s from "@/components/customer/value.module.css";

/** What it is worth. */
export function LeadValue({ estimate, offered, agreed, onSet }: {
  estimate: number | null; offered: number | null; /** What they said yes to. */ agreed: number | null;
  /** Opens the form with the estimate; missing when it ended. */
  onSet?: () => void;
}) {
  const price = agreed ?? offered, value = price ?? estimate;
  return (
    <BandPart>
      <div className={s.value}>
        <h2 className={s.title}>{agreed != null ? "Agreed" : offered != null ? "Offered" : "Estimate"}, net</h2>
        {value != null && value > 0 ? <Sum size="m" value={Math.round(value).toLocaleString("en-GB")} />
          : price === 0 ? <Sum size="m" value="Free" unit={null} />
          : <p className={t.empty}>{onSet ? <button type="button" className="btn sm" onClick={onSet}>Set a value</button> : "None"}</p>}
      </div>
    </BandPart>
  );
}
