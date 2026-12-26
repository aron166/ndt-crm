import { change, type CompareGroup, type Unit } from "@/lib/reports/compare";
import { formatMinutesEn } from "@/lib/leads/first-contact";
import { money } from "@/lib/money";
import s from "./compare-table.module.css";

const show = (n: number | null, unit: Unit) => (n == null ? "-" : unit === "money" ? money(n) : unit === "minutes" ? formatMinutesEn(n) : n.toLocaleString("en-GB"));
/** On a phone "Ft" stands once, with the name of the row. */
const cell = (text: string) => (text.endsWith(" Ft") ? <>{text.slice(0, -3)}<span className={s.unit}> Ft</span></> : text);
const signed = (n: number | null, unit: Unit) => (n == null || n === 0 ? show(n === 0 ? 0 : null, "count") : `${n > 0 ? "+" : "-"}${show(Math.abs(n), unit)}`);

/** The words of the app for what the report counts, by its row and group. */
const WORDS: Record<string, string> = { leads: "New opportunities", "a-total": "Tier A opportunities", sources: "New opportunities by source" };

/** The report in one table: this period, the one before it, the difference. Groups are its parts, not tables of their own. */
export function CompareTable({ groups, days }: { groups: CompareGroup[]; days: number }) {
  return (
    <table className={s.table}>
      <caption className="sr-only">The last {days} days beside the {days} days before</caption>
      <thead>
        <tr><th scope="col"><span className="sr-only">Number</span></th><th scope="col">Last {days} days</th><th scope="col">{days} days before</th><th scope="col">Change</th></tr>
      </thead>
      {groups.map((g) => (
        <tbody key={g.key}>
          <tr className={s.group}><th scope="rowgroup" colSpan={4}><h2>{WORDS[g.key] ?? g.label}</h2></th></tr>
          {g.rows.map((r) => (
            <tr key={r.key} className={s.row}>
              <th scope="row">{WORDS[r.key] ?? r.label}{r.unit === "money" && <span className={s.once}>, Ft</span>}{r.about && <span className={s.about}> {r.about}</span>}</th>
              <td className={s.now} data-none={!r.now || undefined}>{cell(show(r.now, r.unit))}</td>
              <td>{cell(show(r.before, r.unit))}</td>
              <td>{cell(signed(change(r), r.unit))}</td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}
