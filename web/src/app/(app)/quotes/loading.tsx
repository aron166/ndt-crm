import { ListSkeleton } from "@/components/frame/ListSkeleton";
import { MainOff } from "@/components/frame/MainOff";

export default function Loading() {
  return <ListSkeleton at="/quotes" band={128} bandPhone={259} main={<MainOff>New opportunity</MainOff>} recordBand={0} />;
}
