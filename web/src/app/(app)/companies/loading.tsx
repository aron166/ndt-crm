import { ListSkeleton } from "@/components/frame/ListSkeleton";
import { MainOff } from "@/components/frame/MainOff";

export default function Loading() {
  return <ListSkeleton at="/companies" band={123} bandPhone={221} main={<MainOff>New company</MainOff>} />;
}
