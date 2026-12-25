"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Plus, Users, FileText, Megaphone } from "lucide-react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createCampaign } from "@/app/actions/campaigns";
import { FormField } from "@/components/ui/FormField";
import k from "@/components/astryx/page.module.css";
import s from "../marketing.module.css";
import { useBusy } from "@/lib/use-busy";

interface CampaignRow {
  id: number;
  name: string;
  description: string | null;
  isArchived: boolean;
  slug: string;
  senderName: string | null;
  currentWave: number | null;
  audienceName: string | null;
  contentCount: number;
}

/** The pre-v2 segment campaigns list, rendered inside the campaigns hub (type=marketing). */
export function CampaignsClient({
  campaigns, senders,
}: {
  campaigns: CampaignRow[];
  senders: { id: number; name: string }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [slug, setSlug] = useState("");
  const [senderUserId, setSenderUserId] = useState("");
  const [currentWave, setCurrentWave] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useBusy();

  const active = campaigns.filter((c) => !c.isArchived);
  const archived = campaigns.filter((c) => c.isArchived);

  function handleClose() {
    if (isPending) return;
    setOpen(false);
    setName("");
    setDescription("");
    setSlug("");
    setSenderUserId("");
    setCurrentWave("");
    setError(null);
  }

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await createCampaign({
        name,
        description,
        slug: slug || undefined,
        senderUserId: senderUserId ? Number(senderUserId) : null,
        currentWave: currentWave ? Number(currentWave) : null,
      });
      if (res?.error) { setError(res.error); return; }
      setOpen(false);
      setName("");
      setDescription("");
      setSlug("");
      setSenderUserId("");
      setCurrentWave("");
      if (res?.id) router.push(`/marketing/campaigns/${res.id}`);
      else router.refresh();
    });
  }

  return (
    <div>
      <div className={k.groupHead}>
        <span className={k.muted}>Campaigns and their audiences: the outbound list comes from a segment.</span>
        <button type="button" className={k.btn} onClick={() => setOpen(true)}>
          <Plus className="size-4" /> New segment campaign
        </button>
      </div>

      {campaigns.length === 0 ? (
        <div className={`${k.empty} ${s.emptyC}`}>
          <Megaphone className="size-6 mx-auto mb-2" style={{ opacity: 0.5 }} />
          No campaigns yet. Create one and give it an audience.
        </div>
      ) : (
        <div className={s.stackLg}>
          <CampaignGroup rows={active} />
          {archived.length > 0 && (
            <div>
              <div className={k.groupHead}>
                <h2 className={k.groupTitle}>Archived</h2>
                <span className={`${k.muted} ${k.num}`}>{archived.length}</span>
              </div>
              <CampaignGroup rows={archived} />
            </div>
          )}
        </div>
      )}

      <Dialog open={open} onOpenChange={(o) => !o && handleClose()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New campaign</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4">
            <FormField label="Name" required>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Q3 NDT outreach" autoFocus />
            </FormField>
            <FormField label="Description">
              <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" rows={3} />
            </FormField>
            <FormField
              label="Outbound key (slug)"
              hint="Goes on every cold email in this campaign. Left empty, it is made from the name."
            >
              <Input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="Optional" />
            </FormField>
            <FormField label="Sender">
              <select
                value={senderUserId}
                onChange={(e) => setSenderUserId(e.target.value)}
                className={s.field}
                style={{ width: "100%" }}
              >
                <option value="">No sender yet</option>
                {senders.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </FormField>
            <FormField label="Wave">
              <Input
                type="number" min={1} max={52}
                value={currentWave}
                onChange={(e) => setCurrentWave(e.target.value)}
                placeholder="Optional"
              />
            </FormField>
            {error && <p className={k.error}>{error}</p>}
            <DialogFooter>
              <button type="button" className={k.btn} onClick={handleClose} disabled={isPending}>Cancel</button>
              <button type="submit" className={`${k.btn} ${k.btnPrimary}`} disabled={isPending}>
                {isPending ? "Creating..." : "Create"}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CampaignGroup({ rows }: { rows: CampaignRow[] }) {
  if (rows.length === 0) {
    return <p className={k.muted}>No active campaigns.</p>;
  }
  return (
    <div>
      {rows.map((c) => (
        <div key={c.id} className={k.row}>
          <span className={k.bar} />
          <div className={k.cell}>
            <Link href={`/marketing/campaigns/${c.id}`} className={k.name}>{c.name}</Link>
            <span className={k.muted}>
              {c.slug}
              {c.senderName && ` · ${c.senderName}`}
              {c.currentWave != null && ` · wave ${c.currentWave}`}
            </span>
          </div>
          <div className={k.cell}>
            {c.description && <span className={k.muted}>{c.description}</span>}
          </div>
          <div className={k.cell}>
            <span className={`${k.muted} ${s.iconText}`} title="Audience">
              <Users className="size-3.5" />
              {c.audienceName ?? "-"}
            </span>
          </div>
          <div className={k.cellEnd}>
            <span className={`${k.muted} ${k.num} ${s.iconText}`} title="Content">
              <FileText className="size-3.5" />
              {c.contentCount}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}
