"use client";

import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore } from "lucide-react";
import { setCampaignArchived } from "@/app/actions/campaigns";
import { useBusy } from "@/lib/use-busy";

export function ArchiveCampaign({ id, archived }: { id: number; archived: boolean }) {
  const router = useRouter();
  const [busy, run] = useBusy();
  const flip = () => run(async () => { await setCampaignArchived(id, !archived); router.refresh(); });
  return <button type="button" className="btn" disabled={busy} onClick={flip}>{archived ? <><ArchiveRestore aria-hidden />Restore</> : <><Archive aria-hidden />Archive</>}</button>;
}
