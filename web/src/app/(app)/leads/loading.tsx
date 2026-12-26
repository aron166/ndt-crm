import { ListSkeleton } from "@/components/frame/ListSkeleton";
import { MainOff } from "@/components/frame/MainOff";

export default function Loading() {
  return <ListSkeleton at="/leads" band={132} bandPhone={210} main={<MainOff>New opportunity</MainOff>} />;
}
