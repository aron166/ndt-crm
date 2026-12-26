import { ListSkeleton } from "@/components/frame/ListSkeleton";
import { MainOff } from "@/components/frame/MainOff";

export default function Loading() {
  return <ListSkeleton at="/tasks" band={152} main={<MainOff>New task</MainOff>} recordBand={134} />;
}
