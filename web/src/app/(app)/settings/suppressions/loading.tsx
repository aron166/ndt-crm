import { ListSkeleton } from "@/components/frame/ListSkeleton";
import { MainOff } from "@/components/frame/MainOff";

export default function Loading() {
  return <ListSkeleton at="/settings/suppressions" rows={8} main={<MainOff>Add</MainOff>} />;
}
