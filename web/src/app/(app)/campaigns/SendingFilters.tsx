"use client";

import { useRouter } from "next/navigation";
import { Pick } from "@/components/frame/Pick";
import { outreachStatsHref } from "@/lib/campaigns/labels";

/** Which sends the numbers are of: the campaign, who sent, which wave. */
export function SendingFilters({ campaigns, campaign, senders, sender, waves, wave }: {
  campaigns: string[]; campaign: string; senders: { id: number; name: string }[]; sender: number | null; waves: number[]; wave: number | null;
}) {
  const router = useRouter();
  const go = (next: { campaign?: string; sender?: string; wave?: string }) =>
    router.push(outreachStatsHref({ campaign, sender: sender?.toString(), wave: wave?.toString(), ...next }), { scroll: false });
  return (
    <>
      <Pick label="Campaign" value={campaign} onChange={(e) => go({ campaign: e.target.value })}>{campaigns.map((c) => <option key={c}>{c}</option>)}</Pick>
      <Pick label="Sender" value={sender ?? ""} onChange={(e) => go({ sender: e.target.value })}><option value="">Sender</option>{senders.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Pick>
      <Pick label="Wave" value={wave ?? ""} onChange={(e) => go({ wave: e.target.value })}><option value="">Wave</option>{waves.map((w) => <option key={w} value={w}>Wave {w}</option>)}</Pick>
    </>
  );
}
