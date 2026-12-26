import { ListSkeleton } from "@/components/frame/ListSkeleton";
import { NewTaskButton } from "./NewTaskButton";

export default function Loading() {
  return <ListSkeleton at="/tasks" band={152} main={<NewTaskButton />} recordBand={134} />;
}
