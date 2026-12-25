"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { currentTenantId } from "@/lib/access/current";
import { userLeadCtx } from "@/lib/actor";
import { createUploadUrl, safeFileName, statObject } from "@/lib/content/storage";
import { db } from "@/lib/db";
import { reportError } from "@/lib/report-error";
import { isPaper, isPaperOf, PAPER_EVENT, PAPER_WRONG, paperPrefix } from "@/lib/work/papers";

const NOT_NOW = "The file cannot be saved right now. Try again.";
const id = z.number().int().positive();
const fileSchema = z.object({ name: z.string().min(1).max(300), type: z.string().max(100), size: z.number().int().nonnegative() }).strict();

const isJob = async (tenantId: number, workId: number) =>
  id.safeParse(workId).success && (await db.work.count({ where: { id: workId, tenantId } })) > 0;

/** Where the browser may put this one file. It counts once savePaper has seen it there. */
export async function requestPaperUpload(workId: number, file: { name: string; type: string; size: number }): Promise<{ path: string; token: string } | { error: string }> {
  const ctx = await userLeadCtx(await currentTenantId());
  if ("error" in ctx) return { error: ctx.error };
  if (!(await isJob(ctx.tenantId, workId))) return { error: "Job not found" };
  const f = fileSchema.safeParse(file);
  if (!f.success || !isPaper(f.data.type, f.data.size)) return { error: PAPER_WRONG };
  try {
    const path = `${paperPrefix(ctx.tenantId, workId)}${randomUUID()}-${safeFileName(f.data.name)}`;
    return { path, token: (await createUploadUrl(path)).token };
  } catch (err) {
    reportError("work.requestPaperUpload", err, { workId });
    return { error: NOT_NOW };
  }
}

/** The file arrived: from now on it is a paper of the job. */
export async function savePaper(workId: number, path: string): Promise<{ success: true } | { error: string }> {
  const ctx = await userLeadCtx(await currentTenantId());
  if ("error" in ctx) return { error: ctx.error };
  if (!(await isJob(ctx.tenantId, workId))) return { error: "Job not found" };
  if (typeof path !== "string" || !isPaperOf(path, ctx.tenantId, workId)) return { error: NOT_NOW };
  const found = await statObject(path).catch((err) => { reportError("work.savePaper", err, { workId }); return null; });
  if (!found) return { error: NOT_NOW };
  if (!isPaper(found.mimeType, found.size)) return { error: PAPER_WRONG };
  const row = { tenantId: ctx.tenantId, workId, event: PAPER_EVENT, note: path };
  // A second tap, or a retry after a lost answer: it is there already.
  if (!(await db.workEvent.findFirst({ where: row, select: { id: true } }))) await db.workEvent.create({ data: { ...row, actorUserId: ctx.userId } });
  revalidatePath(`/work/${workId}`);
  return { success: true };
}
