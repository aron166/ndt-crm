import Link from "next/link";
import { Columns3, Rows3 } from "lucide-react";
import k from "@/components/astryx/page.module.css";

/** The same leads as a list or as a board. */
export function ViewSwitch({ current, listHref, boardHref }: { current: "list" | "board" | null; listHref: string; boardHref: string }) {
  const item = (key: "list" | "board", label: string, href: string, Icon: typeof Rows3) => (
    <Link href={href} className={`${k.segItem} ${current === key ? k.segItemOn : ""}`} aria-current={current === key ? "page" : undefined}><Icon size={16} aria-hidden />{label}</Link>
  );
  return <nav className={k.seg} aria-label="View">{item("list", "List", listHref, Rows3)}{item("board", "Board", boardHref, Columns3)}</nav>;
}
