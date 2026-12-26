"use client";

import { useState } from "react";
import { Fact } from "@/components/frame/Fact";
import { Facts } from "@/components/frame/Facts";
import { Section } from "@/components/frame/Section";
import { CATEGORY_LABEL } from "@/lib/content/labels";
import type { ReviewPageData } from "@/lib/content/queries";
import type { ContentCategory } from "@/lib/content/types";
import { CampaignStep } from "./CampaignStep";

/** What it is, what it is for, and the campaign step an email fills. */
export function About({ item, campaigns, liveNumber }: { item: ReviewPageData["item"]; campaigns: string[]; /** The live version, when it is not the newest one. */ liveNumber: number | null }) {
  const [editing, setEditing] = useState(false);
  const email = item.category === "email";
  return (
    <Section title="About" action={email && !editing && <button type="button" className="btn-text" onClick={() => setEditing(true)}>{item.outreachCampaign ? "Change step" : "Set campaign step"}</button>}>
      <Facts>
        <Fact label="Type">{[CATEGORY_LABEL[item.category as ContentCategory] ?? item.category, item.format?.replace(/_/g, " ")].filter(Boolean).join(", ")}</Fact>
        <Fact label="For">{item.purpose}</Fact>
        <Fact label="Campaign">{item.campaign?.name}</Fact>
        <Fact label="In use">{liveNumber !== null && `Version ${liveNumber}`}</Fact>
        <Fact label="Step">{email && !editing && item.outreachCampaign && `${item.outreachStep} in ${item.outreachCampaign}`}</Fact>
      </Facts>
      {editing && <CampaignStep item={item} campaigns={campaigns} onDone={() => setEditing(false)} />}
    </Section>
  );
}
