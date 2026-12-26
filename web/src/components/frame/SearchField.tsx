import type { ComponentProps } from "react";
import { Search } from "lucide-react";
import s from "./search-field.module.css";

/** A search field 32 high, 232 wide, as wide as the phone allows. Takes everything an <input> takes; `label` is its name. */
export function SearchField({ label, ...input }: ComponentProps<"input"> & { label: string }) {
  return (
    <label className={s.field}>
      <Search size={16} strokeWidth={1.7} aria-hidden />
      <input type="search" placeholder={label} aria-label={label} data-bare {...input} />
    </label>
  );
}
