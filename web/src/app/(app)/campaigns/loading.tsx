import Link from "next/link";
import { Plus } from "lucide-react";
import { ListSkeleton } from "@/components/frame/ListSkeleton";

export default function Loading() {
  return <ListSkeleton at="/campaigns" recordBand={0} main={<Link href="/campaigns/new" className="btn primary"><Plus aria-hidden />New campaign</Link>} />;
}
