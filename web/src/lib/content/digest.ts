import { z } from "zod";
import { db } from "@/lib/db";
import { reportError } from "@/lib/report-error";
import { sendEmail } from "@/lib/integrations/resend";
import { getContentReviewers } from "./reviewers";
import { countOpenDecisions, pendingForReviewerWhere } from "./queries";
import { CATEGORY_LABEL_HU, UI_HU } from "./labels";
import { STALE_REVIEW_MS, type ContentCategory } from "./types";
import { worksInTenant } from "@/lib/access/membership";

/**
 * Daily digest email to reviewers (spec §5): "N anyag vár Önre", oldest first,
 * skipped when N = 0. Split pure/DB the same way the rest of lib/content does —
 * buildDigest and isDigestTime take no DB dependency so they're trivially
 * testable; sendContentDigests is the only part that touches the database.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

export interface DigestItem {
  id: number;
  title: string;
  category: string;
  waitingSince: Date;
}

export interface DigestInput {
  reviewerId: number;
  reviewerName: string;
  items: DigestItem[];
  now: Date;
  baseUrl: string;
  openDecisions?: number;
}

/** "Nagy Péter" (last-name-first) → "Péter"; a single token is used as-is. */
export function firstName(reviewerName: string): string {
  const parts = reviewerName.trim().split(/\s+/);
  return parts[parts.length - 1] || reviewerName;
}

export function buildDigest(input: DigestInput): { subject: string; text: string } | null {
  const { reviewerName, items, now, baseUrl, openDecisions = 0 } = input;
  // A reviewer with zero items but open decisions still has work waiting: only
  // skip the email when there is truly nothing for them.
  if (items.length === 0 && openDecisions <= 0) return null;

  const oldestFirst = [...items].sort((a, b) => a.waitingSince.getTime() - b.waitingSince.getTime());
  const lines = oldestFirst.map((item) => {
    const days = Math.floor((now.getTime() - item.waitingSince.getTime()) / DAY_MS);
    const label = CATEGORY_LABEL_HU[item.category as ContentCategory] ?? item.category;
    // Long waits are called out in WORDS (no glyphs — portfolio law 2026-09-17).
    const stale = now.getTime() - item.waitingSince.getTime() > STALE_REVIEW_MS;
    // Plain sentences, no dash glyphs: this text goes into an email.
    const age = stale ? `${days} napja vár, régóta` : `${days} napja vár`;
    return `- ${item.title} (${label}), ${age}. ${baseUrl}/marketing/${item.id}`;
  });

  const subject = items.length > 0
    ? `${items.length} anyag vár Önre`
    : `${openDecisions} megválaszolatlan kérdés vár Önre`;

  const decisionLines = openDecisions > 0
    ? [UI_HU.digestDecisions(openDecisions), `${baseUrl}/marketing/decisions`, ""]
    : [];

  const text = [
    `Kedves ${firstName(reviewerName)}!`,
    "",
    ...lines,
    ...(lines.length > 0 ? [""] : []),
    ...decisionLines,
    `Az összes anyag itt: ${baseUrl}/marketing`,
    "A napi összefoglaló ott kapcsolható ki.",
  ].join("\n");
  return { subject, text };
}

/**
 * Mon–Fri morning in Europe/Budapest, independent of process TZ.
 *
 * The Vercel plan is Hobby: a cron may run ONCE A DAY, so the single 06:00 UTC
 * run lands at 08:00 Budapest in summer and 07:00 in winter, and Hobby crons
 * may fire late within the hour. So the window is 07:00–08:59 local, and
 * sendContentDigests' once-per-day claim stops a retry from sending twice.
 */
export const DIGEST_HOURS = [7, 8];
export function isDigestTime(now: Date): boolean {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Budapest",
    hour: "numeric",
    hour12: false,
    weekday: "short",
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value);
  const weekday = parts.find((p) => p.type === "weekday")?.value;
  const isWeekday = weekday !== undefined && weekday !== "Sat" && weekday !== "Sun";
  return isWeekday && DIGEST_HOURS.includes(hour);
}

const optOutSchema = z.array(z.number().int().positive());

/** `tenants.settings.contentDigestOptOut` — reviewer user ids who turned the digest off. */
export function digestOptOutFromSettings(settings: unknown): number[] {
  const parsed = optOutSchema.safeParse((settings as { contentDigestOptOut?: unknown } | null)?.contentDigestOptOut);
  return parsed.success ? parsed.data : [];
}

/**
 * Sends the digest to every configured reviewer who hasn't opted out and has
 * pending items. Never throws — a failure for one reviewer is reported and
 * the others still get theirs. `skipLog: true` on the send: a digest is not a
 * CRM interaction with a person/company.
 */
export async function sendContentDigests(
  tenantId: number,
  now: Date = new Date(),
  opts: { force?: boolean } = {},
): Promise<{ sent: number; skipped: number; reason?: string }> {
  if (!opts.force && !isDigestTime(now)) {
    return { sent: 0, skipped: 0, reason: "not_digest_time" };
  }

  // Double-send guard: the cron fires twice a day (06:00 + 07:00 UTC) to cover
  // both sides of the DST switch, and only one of those lands at 08:00
  // Budapest — but a retry or a slow first run could still race a second
  // trigger. Atomically claim today's Budapest date on the tenant row; only
  // the caller that flips it from "not today" actually sends. `force` (manual
  // resends) bypasses the claim entirely.
  if (!opts.force) {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest" }).format(now);
    const claimed = await db.$executeRaw`
      UPDATE "tenants"
         SET "settings" = jsonb_set(
               CASE WHEN jsonb_typeof("settings") = 'object' THEN "settings" ELSE '{}'::jsonb END,
               '{contentDigestLastSentOn}', to_jsonb(${today}::text), true)
       WHERE "id" = ${tenantId}
         AND COALESCE("settings"->>'contentDigestLastSentOn', '') <> ${today}`;
    if (claimed === 0) {
      return { sent: 0, skipped: 0, reason: "already_sent" };
    }
  }

  const reviewerIds = await getContentReviewers(tenantId);
  if (reviewerIds.length === 0) return { sent: 0, skipped: 0, reason: "no_reviewers" };

  const tenant = await db.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
  const optOut = digestOptOutFromSettings(tenant?.settings);
  const baseUrl = process.env.APP_BASE_URL ?? "https://ndt-crm.vercel.app";

  let sent = 0;
  let skipped = 0;

  // ponytail: no userId -> aron|peter mapping exists in this codebase, so
  // every reviewer gets the same tenant-wide open-decision count rather than
  // one scoped to them; narrow with forWhom once that mapping exists. Hoisted
  // out of the loop below: the arguments never change per reviewer, so one
  // call covers all of them.
  const openDecisions = await countOpenDecisions(tenantId);

  for (const reviewerId of reviewerIds) {
    try {
      if (optOut.includes(reviewerId)) {
        skipped++;
        continue;
      }
      const user = await db.user.findFirst({
        where: { id: reviewerId, ...worksInTenant(tenantId) },
        select: { name: true, email: true },
      });
      if (!user) {
        skipped++;
        continue;
      }

      const pending = await db.contentItem.findMany({
        where: pendingForReviewerWhere(tenantId, reviewerId),
        select: { id: true, title: true, category: true, currentVersion: { select: { createdAt: true } } },
      });

      const digest = buildDigest({
        reviewerId,
        reviewerName: user.name,
        items: pending
          .filter((i) => i.currentVersion)
          .map((i) => ({ id: i.id, title: i.title, category: i.category, waitingSince: i.currentVersion!.createdAt })),
        now,
        baseUrl,
        openDecisions,
      });
      if (!digest) {
        skipped++;
        continue;
      }

      const res = await sendEmail({ tenantId, to: user.email, subject: digest.subject, text: digest.text, skipLog: true });
      if (res.ok) {
        sent++;
      } else {
        skipped++;
        reportError("content.digest", new Error(res.error), { reviewerId });
      }
    } catch (err) {
      skipped++;
      reportError("content.digest", err, { reviewerId });
    }
  }

  return { sent, skipped };
}
