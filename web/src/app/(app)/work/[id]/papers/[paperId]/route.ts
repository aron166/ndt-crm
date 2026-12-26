import { currentTenantId } from "@/lib/access/current";
import { signedViewUrls } from "@/lib/content/storage";
import { db } from "@/lib/db";
import { reportError } from "@/lib/report-error";
import { isPaperOf, PAPER_EVENT } from "@/lib/work/papers";

/** GET /work/[id]/papers/[paperId]: opens a signed paper of the job through a link that ends within the hour. Gated by proxy.ts. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; paperId: string }> }) {
  const tenantId = await currentTenantId();
  const { id, paperId } = await params;
  if (!/^\d{1,9}$/.test(id) || !/^\d{1,9}$/.test(paperId)) return new Response("Not found", { status: 404 });
  const row = await db.workEvent.findFirst({ where: { id: Number(paperId), workId: Number(id), tenantId, event: PAPER_EVENT }, select: { note: true } });
  if (!row?.note || !isPaperOf(row.note, tenantId, Number(id))) return new Response("Not found", { status: 404 });
  try {
    const url = (await signedViewUrls([row.note]))[row.note];
    if (url) return new Response(null, { status: 302, headers: { Location: url, "Cache-Control": "no-store" } });
  } catch (err) {
    reportError("work-paper", err, { paperId: Number(paperId) });
  }
  return new Response("The file cannot be opened right now. Try again.", { status: 502 });
}
