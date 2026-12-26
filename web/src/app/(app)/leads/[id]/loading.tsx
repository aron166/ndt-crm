import { MainOff } from "@/components/frame/MainOff";
import { RecordSkeleton } from "@/components/frame/RecordSkeleton";

export default function Loading() {
  return <RecordSkeleton at="/leads" band={241} bandPhone={312} main={<MainOff>Create an offer</MainOff>} />;
}
