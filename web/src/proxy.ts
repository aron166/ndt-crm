import { createServerClient } from "@supabase/ssr";
import { membershipsOf } from "@/lib/access/membership";
import { sessionClaims } from "@/lib/supabase/claims";
import { NextResponse, type NextRequest } from "next/server";

/**
 * THIS FILE IS THE MIDDLEWARE. There is no `middleware.ts` in this repo and
 * there is not meant to be one: this Next version names it `proxy.ts`, and the
 * `config.matcher` at the bottom is what makes it run.
 *
 * Its absence is therefore NOT evidence that a route is unauthenticated. Every
 * path runs through the session gate below unless `isServiceApiPath` lists it,
 * so an app route or an `/api/...` route that is NOT on that list already
 * requires a Supabase session AND an active membership: no session redirects to
 * /login, a session without one gets 403 on /api and a redirect elsewhere.
 *
 * Written down because a reviewer concluded "no middleware.ts, so
 * /api/search/persons is public" and filed it as a finding (PR #116). It is
 * not public; `curl` without a cookie gets a 307 to /login. Check this list
 * before reporting a route as unauthenticated.
 */

/**
 * Paths that authenticate themselves (app key, CRON_SECRET) instead of a
 * session cookie, so the session gate must not redirect them to /login.
 * Exported so the list is testable — a route that silently falls off it is
 * unreachable in production and nothing else in the build notices (PR #93).
 *
 * Entity routes are anchored to the id shape they actually serve: a prefix
 * match would hand the bypass to any future nested route without review.
 */
export function isServiceApiPath(pathname: string): boolean {
  return (
    pathname === "/api/events" ||
    pathname === "/api/conversations" ||
    pathname === "/api/leads" ||
    pathname === "/api/suppressions" ||
    pathname === "/api/companies" || // GET, scope companies:read
    pathname === "/api/activities" ||
    pathname === "/api/stage-proposals" ||
    pathname === "/api/outreach/unsubscribe" || // signed link, recipients have no session
    pathname === "/api/webhooks/resend" || // signed by Resend, no session
    pathname.startsWith("/api/leads/") ||
    pathname === "/api/content" ||
    // Content approval loop (app key): queue, live, claim, versions. Anchored —
    // a future /api/content/:id/review must NOT inherit the bypass.
    pathname === "/api/content/queue" ||
    pathname === "/api/content/live" ||
    /^\/api\/content\/\d+\/(claim|versions)$/.test(pathname) ||
    pathname === "/api/calls/result" ||
    pathname === "/api/calls/pending" ||
    /^\/api\/(companies|persons)\/\d+$/.test(pathname) ||
    pathname === "/api/deals" ||
    /^\/api\/deals\/\d+$/.test(pathname) ||
    pathname === "/api/bookings" ||
    pathname === "/api/outreach/targets" ||
    pathname === "/api/outreach/drafts" ||
    pathname === "/api/cron/automations" ||
    pathname === "/api/cron/reply-intake" ||
    pathname === "/api/cron/campaign-send" ||
    pathname === "/api/cron/content-digest" ||
    pathname === "/api/cron/weekly-report" ||
    pathname === "/api/cron/explee-sync" ||
    pathname === "/api/reports/weekly" ||
    // Campaigns (slice 1): app keys read, create drafts, propose, load members, pause, log
    // outcomes. approve, stop and steps are NOT here: they are session routes (Áron launches).
    /^\/api\/campaigns(\/[A-Za-z0-9_-]{1,80}(\/(specify|members|lead-audience|pause|today|outcome|analytics))?)?$/.test(pathname) ||
    pathname === "/api/reports/campaigns" ||
    // Open campaign specification requests: an outside agent polls them with its app key (item 6).
    pathname === "/api/specification-requests" ||
    pathname === "/api/assistant/callnote" ||
    pathname === "/api/health"
  );
}

export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Local JWT check (lib/supabase/claims.ts); refreshes an expired session through setAll above.
  const user = await sessionClaims(supabase);

  const isLoginPage = request.nextUrl.pathname === "/login";
  const isAuthRoute = request.nextUrl.pathname.startsWith("/auth/");
  // Service-to-service ingestion endpoints authenticate with a service-role
  // Bearer key (validated in-route), not a session cookie. Without this bypass
  // the session gate redirects their callers to /login, so external apps
  // (VeloQuote, agents, BirdsView webhooks) can never reach them. The cron
  // endpoint likewise self-authenticates with CRON_SECRET, not a session.
  // /api/health is intentionally public: uptime monitors can't hold a session,
  // and the route reveals nothing beyond up/down.
  const isServiceApi = isServiceApiPath(request.nextUrl.pathname);

  if (!user && !isLoginPage && !isAuthRoute && !isServiceApi) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  // A session is not a CRM user (signups are open; an active membership is the allow-list).
  // Gate here, not only in the (app) layout: a layout does not run for an RSC
  // request of a page segment (Vanda, #100). Service APIs authenticate themselves.
  const needsCrmUser = Boolean(user) && !isServiceApi && !isAuthRoute;
  const isCrmUser = needsCrmUser && (await membershipsOf(user!.email)).length > 0;

  if (needsCrmUser && !isCrmUser && !isLoginPage) {
    if (request.nextUrl.pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "?denied=1";
    return NextResponse.redirect(url);
  }

  if (user && isLoginPage && isCrmUser) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
