import type { AppKeyScope } from "./app-key-auth";

// What each app-key scope lets an app do, for the key screen. Client-safe: no db import (type-only above).
export const SCOPE_INFO: Record<AppKeyScope, { label: string; hint: string }> = {
  "leads:write": { label: "Write leads", hint: "The app can send new leads into the CRM, or use an external ID to say it already sent one." },
  "prospects:write": { label: "Write campaign members", hint: "The app can add people to a campaign or remove them." },
  read: { label: "Read", hint: "The app can view leads, jobs, campaign members and call transcripts, but cannot change anything." },
  "companies:read": { label: "Read companies", hint: "The app can fetch the company list to compare its own data with the CRM." },
  "suppressions:read": { label: "Read suppression list", hint: "The app can fetch who must not be contacted, so it writes to nobody who unsubscribed." },
  "activities:write": { label: "Write activities", hint: "The app can log emails, replies or notes on a person, company or lead, but cannot change existing ones." },
  "stage-proposals": { label: "Stage proposals", hint: "The app can read the stage moves it proposed for the old deals. New ones are refused." },
};

/** One click ticks what the Corvid connector needs: companies, do-not-contact, leads with external id, activities, stage proposals. */
export const CORVID_PRESET: readonly AppKeyScope[] = ["companies:read", "suppressions:read", "leads:write", "activities:write", "stage-proposals"];

/** Display order in the form. */
export const SCOPE_ORDER = Object.keys(SCOPE_INFO) as AppKeyScope[];
