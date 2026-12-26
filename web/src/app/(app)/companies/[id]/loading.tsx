import { Plus } from "lucide-react";
import { RecordSkeleton } from "@/components/frame/RecordSkeleton";

export default function Loading() {
  return <RecordSkeleton at="/companies" band={186} bandPhone={295} main={<button type="button" className="btn primary" disabled><Plus aria-hidden /><span>New opportunity</span></button>} />;
}
