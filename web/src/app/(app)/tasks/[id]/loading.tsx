import { Check } from "lucide-react";
import { RecordSkeleton } from "@/components/frame/RecordSkeleton";

export default function Loading() {
  return <RecordSkeleton at="/tasks" band={134} main={<button type="button" className="btn primary" disabled><Check aria-hidden />Done</button>} />;
}
