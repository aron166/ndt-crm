import f from "@/components/frame/form.module.css";
import type { AppKeyScope } from "@/lib/app-key-auth";
import { SCOPE_INFO, SCOPE_ORDER } from "@/lib/app-key-scopes";

export function ScopePicker({ value, onChange, disabled }: { value: AppKeyScope[]; onChange: (v: AppKeyScope[]) => void; disabled?: boolean }) {
  return (
    <div>
      {SCOPE_ORDER.map((sc) => (
        <label key={sc} className={f.check}>
          <input type="checkbox" checked={value.includes(sc)} disabled={disabled} onChange={(e) => onChange(e.target.checked ? [...value, sc] : value.filter((x) => x !== sc))} />
          <span>{SCOPE_INFO[sc].label}<small>{SCOPE_INFO[sc].hint}</small></span>
        </label>
      ))}
    </div>
  );
}
