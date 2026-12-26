import { ListSkeleton } from "@/components/frame/ListSkeleton";

export default function Loading() {
  return <ListSkeleton at="/invoices" band={128} />;
}
