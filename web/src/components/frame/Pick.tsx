import type { ComponentProps } from "react";
import s from "./pick.module.css";

/** A small select without a box, for a filter row. Its first <option value=""> carries the name ("Owner"). */
export function Pick({ label, ...select }: ComponentProps<"select"> & { label: string }) {
  return <select aria-label={label} className={s.pick} data-on={(select.value != null && select.value !== "") || undefined} {...select} />;
}
