import { Check } from "lucide-react";
import { MainOff } from "@/components/frame/MainOff";
import { RecordSkeleton } from "@/components/frame/RecordSkeleton";

export default function Loading() {
  return <RecordSkeleton at="/tasks" band={134} main={<MainOff icon={Check}>Done</MainOff>} />;
}
