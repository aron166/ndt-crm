"use client";
// Members: every member of the campaign, one row each; a row opens the prospect quick view
// (?m=<id> opens one directly, e.g. from the launch-tab check).

import { useState } from "react";
import { Table, type Col } from "@/components/frame/Table";
import { memberStateLabel } from "@/lib/campaigns/labels";
import { SEGMENTS, type SegmentKey } from "@/lib/campaigns/email-preview";
import { en } from "@/lib/en";
import { MemberQuickView } from "@/components/campaigns/MemberQuickView";
import s from "../campaigns.module.css";

export interface MemberRowView {
  id: number; company: string; city: string | null; tier: string | null; lane: string | null;
  segment: SegmentKey | null; state: string; stepPosition: number;
}

const COLS: Col<MemberRowView>[] = [
  { key: "segment", label: "Segment", width: 230, drop: 2, cell: (r) => <span title={r.segment ? en(SEGMENTS[r.segment]) ?? undefined : undefined}>{[r.segment, r.lane].filter(Boolean).join(", ")}</span> },
  { key: "tier", label: "Tier", width: 70, drop: 1, cell: (r) => r.tier ?? "" },
  { key: "step", label: "Step", width: 70, num: true, drop: 3, cell: (r) => r.stepPosition },
  { key: "state", label: "Status", width: 190, phone: "state", cell: (r) => <span className={s.cap}>{memberStateLabel(r.state)}</span> },
];

export function MemberList({ slug, rows, openId }: { slug: string; rows: MemberRowView[]; openId?: number | null }) {
  const [open, setOpen] = useState<number | null>(openId ?? null);
  return (
    <>
      <Table label="Members" rows={rows} cols={COLS} rowKey={(r) => r.id} nameLabel="Company" name={(r) => r.company} about={(r) => r.city} open={(r) => setOpen(r.id)} empty="No members yet. Load a list below." />
      <MemberQuickView slug={slug} memberId={open} onClose={() => setOpen(null)} />
    </>
  );
}
