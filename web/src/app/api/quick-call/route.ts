import { z } from "zod";
import { getActor, NOT_A_CRM_USER } from "@/lib/actor";
import { reportError } from "@/lib/report-error";
import { logLeadCall } from "@/app/actions/leads";
import { logPastCall } from "@/app/actions/past-calls";
import { currentTenantId } from "@/lib/access/current";

// Only the results that are saved a few seconds after the tap (useDeferredCall); every other one waits for its answer.
const id = z.number().int().positive();
const bodySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("lead"), leadId: id, outcome: z.enum(["no_answer", "wrong_number"]), note: z.string().max(20_000), tapId: z.uuid().optional() }),
  z.object({ kind: z.literal("past"), companyId: id, contactId: id.nullable(), outcome: z.enum(["no_answer", "reached", "bad_number", "do_not_call"]) }),
]);

const jsonError = (error: string, status: number) => Response.json({ error }, { status });

/**
 * POST /api/quick-call: a one-tap call result, for a request that must outlive the page (lib/quick-call.ts). A server action
 * is dropped by the browser when the tab closes or navigates. Session auth: the proxy gate, the check here, and the writers'
 * own; they also hold the tenant. JSON only: a form on another site cannot send that.
 */
export async function POST(request: Request) {
  const tenantId = await currentTenantId();
  const { userId } = await getActor(tenantId);
  if (userId == null) return jsonError(NOT_A_CRM_USER, 403);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return jsonError("Érvénytelen kérés.", 415);
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Érvénytelen kérés.", 400);
  const b = parsed.data;
  try {
    const res = b.kind === "lead"
      ? await logLeadCall(b.leadId, { outcome: b.outcome, note: b.note, ...(b.tapId ? { tapId: b.tapId } : {}) })
      : await logPastCall({ companyId: b.companyId, contactId: b.contactId, outcome: b.outcome });
    return Response.json(res, { status: "error" in res ? 422 : 200 });
  } catch (err) {
    reportError("api.quick-call", err, { kind: b.kind });
    return jsonError("Mentés sikertelen: próbáld újra", 500);
  }
}
