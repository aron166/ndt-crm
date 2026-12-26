"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore } from "lucide-react";
import { setCampaignArchived } from "@/app/actions/campaigns";
import { HeaderSave } from "@/components/frame/HeaderSave";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

export function ArchiveCampaign({ id, archived }: { id: number; archived: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, run] = useBusy(() => setError(NOT_SAVED));
  const flip = () => { setError(null); run(async () => { const res = await setCampaignArchived(id, !archived); if (res.error) setError(res.error); else router.refresh(); }); };
  return <HeaderSave error={error}><button type="button" className="btn" disabled={busy} onClick={flip}>{archived ? <><ArchiveRestore aria-hidden />Restore</> : <><Archive aria-hidden />Archive</>}</button></HeaderSave>;
}
