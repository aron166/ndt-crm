import type { ReactNode } from "react";
import { Table, type Col } from "@/components/frame/Table";
import { CATEGORY_LABEL } from "@/lib/content/labels";
import type { LibraryRow } from "@/lib/content/queries";
import type { ContentCategory } from "@/lib/content/types";
import { CopyText } from "../CopyText";

const typeOf = (r: LibraryRow) => CATEGORY_LABEL[r.category as ContentCategory] ?? r.category;
const COLS: Col<LibraryRow>[] = [
  { key: "type", label: "Type", width: 130, cell: typeOf },
  { key: "campaign", label: "Campaign", width: 210, drop: 1, cell: (r) => <span title={r.campaign?.name}>{r.campaign?.name}</span> },
  // A list never loads media: the files are counted here and open with the item.
  { key: "files", label: "Files", width: 70, num: true, drop: 2, cell: (r) => r.assets.length || "" },
  { key: "version", label: "Version", width: 80, num: true, drop: 3, cell: (r) => r.versionNumber },
  { key: "copy", label: "Copy text", bare: true, width: 120, num: true, phone: "act", cell: (r) => <CopyText text={r.body} what={r.title} /> },
];

/** What is approved and can be used, by type. */
export function LiveList({ rows, empty }: { rows: LibraryRow[]; empty: ReactNode }) {
  return <Table label="Live content" rows={rows} cols={COLS.filter((c) => c.key !== "files" || rows.some((r) => r.assets.length > 0))} rowKey={(r) => r.id} nameLabel="Content" name={(r) => r.title} about={(r) => r.purpose} phone={(r) => [typeOf(r), r.purpose].filter(Boolean).join(", ")} href={(r) => `/marketing/${r.id}`} empty={empty} />;
}
