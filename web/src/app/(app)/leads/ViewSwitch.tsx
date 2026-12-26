import { Columns3, Rows3 } from "lucide-react";
import { Switch } from "@/components/frame/Switch";

/** The same leads as a list or as a board. */
export function ViewSwitch({ current, listHref, boardHref }: { current: "list" | "board" | null; listHref: string; boardHref: string }) {
  return (
    <Switch label="View" current={current ?? ""} items={[
      { key: "list", label: "List", href: listHref, icon: <Rows3 aria-hidden /> },
      { key: "board", label: "Board", href: boardHref, icon: <Columns3 aria-hidden /> },
    ]} />
  );
}
