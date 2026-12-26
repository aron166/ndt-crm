import type { ReactNode } from "react";
import Link from "next/link";
import s from "./quiet-link.module.css";

/** A second link in a row of a table: it looks like text and shows itself under the pointer. */
export function QuietLink({ href, children }: { href: string; children: ReactNode }) {
  return /^\w+:/.test(href) ? <a href={href} className={s.link}>{children}</a> : <Link href={href} className={s.link}>{children}</Link>;
}
