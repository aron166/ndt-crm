import { Fragment, isValidElement, type ReactNode } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Empty } from "./Empty";
import s from "./table.module.css";

export interface Col<R> {
  key: string;
  label: string;
  cell: (row: R) => ReactNode;
  /** Pixels. The name takes what is left. */
  width: number;
  /** A number: to the right, in even figures. */
  num?: boolean;
  /** Leaves as the sheet narrows: 1 first (Source), then 2 (Last contact), then 3 (Owner). */
  drop?: 1 | 2 | 3;
  /** Only there while the table has 1300 px or more: good to know, never needed. */
  wide?: boolean;
  /** Its place on a phone: "value" at the end of line one, "state" at the end of line two, "act" a 44 px button beside both. Without one it is not there. */
  phone?: "value" | "state" | "act";
  /** Quiet until the row is pointed at or holds the focus. Always there on touch. */
  hover?: boolean;
  /** The label is only for a screen reader (a column of buttons). */
  bare?: boolean;
  sort?: Sorting;
}
export interface Sorting { href: string; dir?: "asc" | "desc" }

/**
 * Rows 40 high, one line, a hairline between them; on a phone two lines. The whole row is the link of its name, and buttons in a cell
 * stay their own. Works in a server page and in a client list.
 */
export function Table<R>({ label, rows, cols, rowKey, name, about, nameLabel, nameSort, href, open, phone, lead, leadLabel = "Done", under, on, head = true, empty }: {
  /** What the table is of, for a screen reader. */
  label: string;
  rows: readonly R[];
  cols: Col<R>[];
  rowKey: (row: R) => string | number;
  /** The first column: who it is, 600. */
  name: (row: R) => string;
  /** Muted, behind the name on the same line. On a phone the second line, unless `phone` says something better. */
  about?: (row: R) => string | null | undefined;
  nameLabel: string;
  nameSort?: Sorting;
  /** Where the row leads. Without it the row is plain. */
  href?: (row: R) => string | null;
  /** In its place, for a row that opens a dialog on this page: the name is then a button. */
  open?: (row: R) => void;
  /** The second line on a phone: "2 days late, first call". */
  phone?: (row: R) => ReactNode;
  /** A control before the name (the tick of a task). */
  lead?: (row: R) => ReactNode;
  /** The name of that column for a screen reader. */
  leadLabel?: string;
  /** What opens under a row, over its whole width: the answers after a call. */
  under?: (row: R) => ReactNode;
  /** The opened row, for a list that opens its rows in a pane beside it: the list then stays where it was scrolled to. */
  on?: (row: R) => boolean;
  /** Off for the second and later groups of one list: the columns still line up. */
  head?: boolean;
  empty?: ReactNode;
}) {
  if (rows.length === 0 && empty) return isValidElement(empty) && empty.type === Empty ? empty : <Empty>{empty}</Empty>;
  return (
    <div className={s.wrap}>
      {/* Roles are written out: a phone shows the rows as grids, and that takes the table away from a screen reader. */}
      <table className={s.table} role="table" aria-label={label}>
        <thead role="rowgroup" className={head ? s.head : s.off}>
          <tr role="row">
            {lead && <th role="columnheader" scope="col" className={s.lead}><span className="sr-only">{leadLabel}</span></th>}
            <Head label={nameLabel} sort={nameSort} />
            {cols.map((c) => <Head key={c.key} label={c.label} sort={c.sort} col={c} />)}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((r) => {
            const to = href?.(r), who = name(r), what = about?.(r), second = phone?.(r), below = under?.(r);
            return (<Fragment key={rowKey(r)}>
              <tr role="row" className={s.row} data-on={on?.(r) || undefined}>
                {lead && <td role="cell" className={s.lead}>{lead(r)}</td>}
                <td role="cell" className={s.name} title={[who, what].filter(Boolean).join(", ")}>
                  {to ? <Link href={to} scroll={!on} className={s.link}>{who}</Link>
                    : open ? <button type="button" aria-haspopup="dialog" className={s.link} onClick={() => open(r)}>{who}</button> : <span className={s.link}>{who}</span>}
                  {what && <span className={s.about} data-phone={second == null || undefined}>{what}</span>}
                  {second != null && <span className={s.second}>{second}</span>}
                </td>
                {cols.map((c) => <td key={c.key} role="cell" data-num={c.num || undefined} data-drop={c.wide ? "wide" : c.drop} data-phone={c.phone} data-hover={c.hover || undefined}>{c.cell(r)}</td>)}
              </tr>
              {below && <tr role="row" className={s.under}><td role="cell" colSpan={cols.filter((c) => !c.drop).length + (lead ? 2 : 1)}>{below}</td></tr>}
            </Fragment>);
          })}
        </tbody>
      </table>
    </div>
  );
}

function Head<R>({ label, sort, col }: { label: string; sort?: Sorting; col?: Col<R> }) {
  const Arrow = sort?.dir === "desc" ? ArrowDown : ArrowUp;
  const text = col?.bare ? <span className="sr-only">{label}</span> : label;
  return (
    <th role="columnheader" scope="col" style={col && { width: col.width }} data-num={col?.num || undefined} data-drop={col?.wide ? "wide" : col?.drop} aria-sort={sort?.dir && (sort.dir === "desc" ? "descending" : "ascending")}>
      {sort ? <Link href={sort.href} scroll={false}>{text}{sort.dir && <Arrow size={12} aria-hidden />}</Link> : text}
    </th>
  );
}
