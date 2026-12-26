import { CreatePersonButton } from "@/components/CreatePersonButton";
import { ListSkeleton } from "@/components/frame/ListSkeleton";

export default function Loading() {
  return <ListSkeleton at="/persons" main={<CreatePersonButton />} />;
}
