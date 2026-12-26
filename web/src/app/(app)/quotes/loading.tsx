import { ListSkeleton } from "@/components/frame/ListSkeleton";
import { CreateLeadButton } from "../leads/CreateLeadButton";

export default function Loading() {
  return <ListSkeleton at="/quotes" band={128} bandPhone={259} main={<CreateLeadButton />} recordBand={0} />;
}
