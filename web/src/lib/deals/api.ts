import { z } from "zod";

// Wire shapes for /api/deals (app key), read only.

const emptyToUndef = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const optInt = z.preprocess(emptyToUndef, z.coerce.number().int().positive().optional());

export const DEAL_PAGE_SIZE_MAX = 100;
export const dealListQuerySchema = z.object({
  pipeline_id: optInt,
  stage_id: optInt,
  page: z.preprocess(emptyToUndef, z.coerce.number().int().positive().default(1)),
  page_size: z.preprocess(emptyToUndef, z.coerce.number().int().positive().max(DEAL_PAGE_SIZE_MAX).default(25)),
  updated_since: z.preprocess(emptyToUndef, z.coerce.date().optional()),
});

/** What a write to the old jobs is answered with (410). */
export const DEALS_GONE = "Jobs now come from accepted offers. The old deals can only be read.";

export const DEAL_API_SELECT = {
  id: true, title: true, value: true, currency: true, pipelineId: true, stageId: true,
  companyId: true, personId: true, assignedToId: true, customFields: true,
  expectedCloseDate: true, stageEnteredAt: true, createdAt: true, updatedAt: true,
  stage: { select: { name: true, isTerminalWon: true, isTerminalLost: true } },
  company: { select: { name: true } },
  convertedFromLeads: { select: { id: true } },
} as const;
