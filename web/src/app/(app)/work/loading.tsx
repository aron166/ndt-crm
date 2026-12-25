import { TablePageSkeleton } from "@/components/PageSkeleton";
export default function Loading() {
  return <div data-canvas><TablePageSkeleton cols={4} rows={6} /></div>;
}
