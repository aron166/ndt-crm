import { syncExplee } from "@/lib/leads/explee-sync";
import { reportError } from "@/lib/report-error";
import { HOME_TENANT_ID } from "@/lib/access/home";

// One GET per replied contact, serially: give it the same headroom as reply-intake.
export const maxDuration = 60;

// Daily Explee reply import (web/vercel.json). Same gate as the other crons:
// Vercel sends `Authorization: Bearer <CRON_SECRET>`, anything else is refused.
// Read-only against Explee; see lib/leads/explee-sync.ts.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  try {
    const r = await syncExplee(HOME_TENANT_ID);
    return Response.json("error" in r ? { ok: false, error: r.error } : { ok: true, ...r });
  } catch (err) {
    reportError("cron.explee-sync", err);
    return Response.json({ ok: false, error: "Internal error" }, { status: 500 });
  }
}
