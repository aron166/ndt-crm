import { statusLabel } from "@/lib/campaigns/labels";
import s from "./campaign-state.module.css";

/** Where a campaign stands: a dot and the word. */
export function CampaignState({ status }: { status: string }) {
  return <span className={s.state} data-s={status}>{statusLabel(status)}</span>;
}
