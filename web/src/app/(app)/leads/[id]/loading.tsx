import { Plus } from "lucide-react";
import { RecordSkeleton } from "@/components/frame/RecordSkeleton";

export default function Loading() {
  return <RecordSkeleton at="/leads" band={241} bandPhone={312} main={<button type="button" className="btn primary" disabled><Plus aria-hidden /><span>Create an offer</span></button>} />;
}
