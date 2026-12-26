import Link from "next/link";
import { telHref } from "@/lib/phone";
import s from "./person-rows.module.css";

export interface PersonRow { key: number; href: string; name: string; note?: string | null; phone?: string | null; email?: string | null; /** Text buttons under it. */ actions?: React.ReactNode; /** One button at the end of the name. */ menu?: React.ReactNode }

/** The people of a company, or the companies of a person, in a rail: who, what they do there, how to reach them. */
export function PersonRows({ rows }: { rows: PersonRow[] }) {
  return (
    <ul className={s.list}>
      {rows.map((x) => (
        <li key={x.key}>
          <div className={s.top}><Link href={x.href} className={s.name}>{x.name}</Link>{x.menu}</div>
          {x.note && <span>{x.note}</span>}
          {telHref(x.phone) ? <a href={telHref(x.phone)!}>{x.phone}</a> : x.phone && <span>{x.phone}</span>}
          {x.email && <a href={`mailto:${x.email}`}>{x.email}</a>}
          {x.actions && <div className={s.do}>{x.actions}</div>}
        </li>
      ))}
    </ul>
  );
}
