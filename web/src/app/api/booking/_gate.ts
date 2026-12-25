import { NextRequest, NextResponse } from "next/server";
import { getActor, NOT_A_CRM_USER } from "@/lib/actor";
import { currentTenantId } from "@/lib/access/current";

/**
 * The /api/booking gate. The proxy only proves a session; this proves a CRM
 * user of the business they work in. Returns both ids, or the 403 to send back.
 */
export async function crmUser(): Promise<{ tenantId: number; userId: number } | NextResponse> {
  const tenantId = await currentTenantId();
  const { userId } = await getActor(tenantId);
  return userId == null ? NextResponse.json({ error: NOT_A_CRM_USER }, { status: 403 }) : { tenantId, userId };
}

export async function jsonBody(req: NextRequest): Promise<unknown> {
  return req.json().catch(() => null);
}

export function fail(r: { error: string; status: number }) {
  return NextResponse.json({ error: r.error }, { status: r.status });
}
