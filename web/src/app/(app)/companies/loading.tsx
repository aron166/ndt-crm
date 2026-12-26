import { CreateCompanyButton } from "@/components/CreateCompanyButton";
import { ListSkeleton } from "@/components/frame/ListSkeleton";

export default function Loading() {
  return <ListSkeleton at="/companies" band={123} bandPhone={221} main={<CreateCompanyButton />} />;
}
