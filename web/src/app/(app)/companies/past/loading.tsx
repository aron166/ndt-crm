import { ListSkeleton } from "@/components/frame/ListSkeleton";
import { MainOff } from "@/components/frame/MainOff";

export default function Loading() {
  return <ListSkeleton at="/companies/past" band={138} bandPhone={110} main={<MainOff>New opportunity</MainOff>} />;
}
