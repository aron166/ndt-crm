import type { ReactNode } from "react";
import { FormError } from "@/components/ui/FormError";
import s from "./header-save.module.css";

/** A button of the header that saves at once. The header has no room for words: what went wrong hangs under the button. */
export function HeaderSave({ error, children }: { error: string | null; children: ReactNode }) {
  return <span className={s.root}>{children}{error && <span className={s.said}><FormError>{error}</FormError></span>}</span>;
}
