import { DEFAULT_STAGE_COLORS } from "@/lib/data-colors";
import m from "./setup.module.css";

/** The colours a stage can have. */
export function Swatches({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <div className="field-group" role="group" aria-label="Colour">
      <span className="field-label">Colour</span>
      <div className={m.swatches}>
        {DEFAULT_STAGE_COLORS.map((c, i) => <button key={c} type="button" onClick={() => onChange(c)} className={m.swatch} aria-label={`Colour ${i + 1}`} aria-pressed={value === c} style={{ background: c }} />)}
      </div>
    </div>
  );
}
