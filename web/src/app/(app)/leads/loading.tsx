import { KanbanSkeleton, TablePageSkeleton } from "@/components/PageSkeleton";

/** A phone gets the list, everything else the board (see leads/view.ts). */
export default function Loading() {
  return (
    <>
      <div className="md:hidden"><TablePageSkeleton cols={2} rows={6} /></div>
      <div className="max-md:hidden"><KanbanSkeleton cols={8} /></div>
    </>
  );
}
