import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { getActor } from "@/lib/actor";
import { authorizeUrl, appBaseUrl, GCAL_STATE_COOKIE } from "@/lib/integrations/google-calendar";
import { currentTenantId } from "@/lib/access/current";

// "Naptár összekapcsolása": starts the OAuth code flow for the signed-in CRM user.
// The state is random, kept in an httpOnly cookie and checked on the callback (CSRF).
export async function GET() {
  const tenantId = await currentTenantId();
  const { userId } = await getActor(tenantId);
  if (userId == null) return new Response("Forbidden", { status: 403 });
  const state = randomBytes(24).toString("hex");
  const url = await authorizeUrl(tenantId, state);
  if (!url) return NextResponse.redirect(`${appBaseUrl()}/settings?gcal=not_configured`);
  const res = NextResponse.redirect(url);
  res.cookies.set(GCAL_STATE_COOKIE, `${userId}.${state}`, {
    httpOnly: true, secure: true, sameSite: "lax", path: "/api/google-calendar", maxAge: 600,
  });
  return res;
}
