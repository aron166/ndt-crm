import s from "./mark.module.css";

export type MarkTone = "quiet" | "offer" | "qualified" | "working" | "accepted" | "lost";

/** A state in a list: its colour as a dot, and its word. Never the colour alone. */
export function Mark({ tone = "quiet", children }: { tone?: MarkTone; children: string }) {
  return <span className={s.mark} data-tone={tone}>{children}</span>;
}
