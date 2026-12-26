import type { ReactNode } from "react";
import { FilterBox } from "./FilterBox";
import { Views, type View } from "./Views";
import s from "./filter-row.module.css";

/** The row over a table: the views, then search, the selects, and a view switch at the right end. On a phone the selects wait behind one button. */
export function FilterRow({ label = "Show", views, current = "", search, filters, active = 0, end }: {
  label?: string;
  views?: View[];
  /** The key of the open view. */
  current?: string;
  /** <SearchField>. */
  search?: ReactNode;
  /** <Pick>s and other small controls, 32 high. */
  filters?: ReactNode;
  /** How many of those filters are on: said on the phone, where they are out of sight. */
  active?: number;
  /** <Switch>. */
  end?: ReactNode;
}) {
  return (
    <div className={s.row}>
      {views && <Views label={label} items={views} current={current} />}
      {(search || filters || end) && (
        <div className={s.tools}>
          {search}
          {filters && <FilterBox active={active}>{filters}</FilterBox>}
          {end}
        </div>
      )}
    </div>
  );
}
