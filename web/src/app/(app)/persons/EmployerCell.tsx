import { QuietLink } from "@/components/QuietLink";
import type { EmployerState } from "@/lib/persons/employer";
import s from "./employer-cell.module.css";

/** Where they work; the last place we know of is muted. Nothing for a private person. */
export function EmployerCell({ state }: { state: EmployerState }) {
  if (state.kind === "unknown") return null;
  const link = <QuietLink href={`/companies/${state.companyId}`}>{state.companyName}</QuietLink>;
  return state.kind === "current" ? link : <span className={s.was}>Was at {link}</span>;
}
