import { ListSkeleton } from "@/components/frame/ListSkeleton";
import { CreateLeadButton } from "../../leads/CreateLeadButton";

export default function Loading() {
  return <ListSkeleton at="/companies/past" main={<CreateLeadButton />} />;
}
