import Link from "next/link";
import { BandPart } from "@/components/frame/BandPart";
import { Sum } from "@/components/frame/Sum";
import s from "./count-band.module.css";

/** The first part of a low band: how many wait, in large, and the whole part filters the list by them. A second tap takes it off. */
export function CountFirst({ title, count, of, sub, href, on, late }: { title: string; count: number; /** Small, behind the number. */ of?: string; sub: string; href: string; on: boolean; /** Rust before the title: its part of the line. */ late?: boolean }) {
  return (
    <BandPart tight>
      <Link href={href} scroll={false} className={s.first} aria-current={on ? "true" : undefined}>
        <h2 className={s.title} data-late={late || undefined}>{title}</h2>
        <Sum value={count.toLocaleString("en-GB")} unit={of ?? null} />
        <span className={s.sub} title={sub}>{sub}</span>
      </Link>
    </BandPart>
  );
}
