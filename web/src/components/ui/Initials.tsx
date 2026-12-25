import s from "./initials.module.css";

/** A person as a small round mark. Always beside the written name, so it is hidden from screen readers. */
export function Initials({ name }: { name: string }) {
  const letters = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");
  return <span className={s.mark} aria-hidden>{letters}</span>;
}
