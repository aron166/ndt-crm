import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from "react";

interface FormFieldProps {
  /** A `*` is appended when `required`. */
  label: string;
  /** Marks the field required in the label. Set `required` on the input too. */
  required?: boolean;
  /** Optional help text under the control. */
  hint?: string;
  /** Field-level error; replaces the hint when set. */
  error?: string | null;
  /** Span the full width of a multi-column grid. */
  full?: boolean;
  /** The control: `<input className="input-ds">`, `<select>`, `<textarea>`, … */
  children: ReactNode;
}

/** The label of a control, its hint and its error, in every dialog and form. The layout stays with the caller. */
export function FormField({ label, required, hint, error, full, children }: FormFieldProps) {
  // The label names its control: a tap on it lands in the field, and a screen reader says it.
  const own = useId();
  const control = isValidElement(children) ? (children as ReactElement<{ id?: string }>) : null;
  const id = control ? control.props.id ?? own : undefined;
  return (
    <div className="field-group" style={full ? { gridColumn: "1 / -1" } : undefined}>
      <label className="field-label" htmlFor={id}>{label}{required ? " *" : ""}</label>
      {control && !control.props.id ? cloneElement(control, { id }) : children}
      {error ? (
        <p className="text-[var(--ui-danger-text)]">{error}</p>
      ) : hint ? (
        <p className="text-[var(--ui-text-muted)]">{hint}</p>
      ) : null}
    </div>
  );
}
