import s from "./sum.module.css";

/** A large thin number with its small unit: "8.3M Ft". */
export function Sum({ value, unit = "Ft", size = "l" }: { value: string; unit?: string | null; /** 46, 40 or 28 px. */ size?: "l" | "m" | "s" }) {
  return <span className={s.sum} data-size={size}>{value}{unit && <small>{` ${unit}`}</small>}</span>;
}
