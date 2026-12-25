import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getActor } from "@/lib/actor";
import { connectWithCode, appBaseUrl, GCAL_STATE_COOKIE } from "@/lib/integrations/google-calendar";
import { reportError } from "@/lib/report-error";
import { currentTenantId } from "@/lib/access/current";

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Google redirects here with ?code&state. The state must equal the cookie set by /connect for
// THIS user, so a forged or replayed link cannot attach someone else's calendar.
export async function GET(request: NextRequest) {
  const tenantId = await currentTenantId();
  const done = (result: string) => {
    const res = NextResponse.redirect(`${appBaseUrl()}/settings?gcal=${result}`);
    res.cookies.set(GCAL_STATE_COOKIE, "", { path: "/api/google-calendar", maxAge: 0 });
    return res;
  };
  const { userId } = await getActor(tenantId);
  if (userId == null) return new Response("Forbidden", { status: 403 });

  const state = request.nextUrl.searchParams.get("state") ?? "";
  const code = request.nextUrl.searchParams.get("code") ?? "";
  const cookie = request.cookies.get(GCAL_STATE_COOKIE)?.value ?? "";
  if (!state || !cookie || !same(cookie, `${userId}.${state}`)) return done("bad_state");
  if (!code) return done("denied");
  try {
    const r = await connectWithCode(tenantId, userId, code);
    return done("error" in r ? r.error : "ok");
  } catch (err) {
    reportError("gcal.callback", err);
    return done("error");
  }
}
