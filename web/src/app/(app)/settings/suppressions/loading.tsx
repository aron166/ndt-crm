import { ListSkeleton } from "@/components/frame/ListSkeleton";
import { AddSuppression } from "./AddSuppression";

export default function Loading() {
  return <ListSkeleton at="/settings/suppressions" rows={8} main={<AddSuppression />} />;
}
