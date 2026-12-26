import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from "react";
import f from "./form.module.css";

/** A label over its control, the hint under it. The label names the control, and the hint describes it. */
export function Field({ label, hint, wide, children }: { label: ReactNode; hint?: ReactNode; /** The whole width of a grid of fields. */ wide?: boolean; children: ReactNode }) {
  const own = useId();
  const control = isValidElement(children) ? (children as ReactElement<{ id?: string; "aria-describedby"?: string }>) : null;
  const id = control?.props.id ?? own;
  return (
    <div className={`${f.field}${wide ? ` ${f.wide}` : ""}`}>
      <label className={f.label} htmlFor={id}>{label}</label>
      {control ? cloneElement(control, { id, "aria-describedby": hint ? `${id}-hint` : control.props["aria-describedby"] }) : children}
      {hint && <p id={`${id}-hint`} className={f.hint}>{hint}</p>}
    </div>
  );
}
