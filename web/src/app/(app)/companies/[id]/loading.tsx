import { MainOff } from "@/components/frame/MainOff";
import { RecordSkeleton } from "@/components/frame/RecordSkeleton";

export default function Loading() {
  return <RecordSkeleton at="/companies" band={186} bandPhone={295} main={<MainOff>New opportunity</MainOff>} />;
}
