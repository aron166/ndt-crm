import Link from "next/link";
import type { Who } from "./queries";
import s from "./who-switch.module.css";

const WHO = [["mine", "Mine"], ["all", "Everyone"]] as const;

/** Whose day the page shows. The address is the state. */
export function WhoSwitch({ who }: { who: Who }) {
  return (
    <nav className={s.who} aria-label="Whose day">
      {WHO.map(([key, label]) => <Link key={key} href={`/?who=${key}`} scroll={false} aria-current={key === who ? "page" : undefined}>{label}</Link>)}
    </nav>
  );
}
