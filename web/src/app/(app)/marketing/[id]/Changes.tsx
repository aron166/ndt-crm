import { useMemo } from "react";
import { wordDiff } from "@/lib/content/diff";
import s from "./review.module.css";

/** The text with what went out struck through and what came in underlined. */
export function Changes({ before, after }: { before: string; after: string }) {
  const parts = useMemo(() => wordDiff(before, after), [before, after]);
  return (
    <p className={s.diff}>
      {parts.map((p, i) => (p.type === "same" ? <span key={i}>{p.text}</span> : p.type === "del" ? <del key={i}>{p.text}</del> : <ins key={i}>{p.text}</ins>))}
    </p>
  );
}
