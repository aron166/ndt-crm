import type { ComponentProps } from "react";
import { ChevronDown } from "lucide-react";
import s from "./pick.module.css";

/** A small select without a box, for a filter row. Its first <option value=""> carries the name ("Owner"). */
export function Pick({ label, ...select }: ComponentProps<"select"> & { label: string }) {
  return (
    <span className={s.root}>
      <select aria-label={label} className={s.pick} data-on={(select.value != null && select.value !== "") || undefined} {...select} />
      <ChevronDown size={14} aria-hidden />
    </span>
  );
}
