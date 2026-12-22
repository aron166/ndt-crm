import { headers } from "next/headers";
import { KanbanSkeleton, TablePageSkeleton } from "@/components/PageSkeleton";
import { opensAsList } from "./view";

/** The same rule as the page: a phone waits for the list, a desktop for the board. */
export default async function Loading() {
  const list = opensAsList(undefined, (await headers()).get("user-agent"));
  return list ? <TablePageSkeleton cols={2} rows={6} /> : <KanbanSkeleton cols={8} />;
}
