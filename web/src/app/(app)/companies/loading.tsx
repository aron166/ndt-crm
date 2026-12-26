import { CreateCompanyButton } from "@/components/CreateCompanyButton";
import { ListSkeleton } from "@/components/frame/ListSkeleton";

export default function Loading() {
  return <ListSkeleton at="/companies" main={<CreateCompanyButton />} />;
}
