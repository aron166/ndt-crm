import { db } from "@/lib/db";
import Link from "next/link";
import { opensAsList } from "./view";
import { serializeDates } from "@/lib/serialize";
import { getLeadStatuses, getScriptVariants } from "@/lib/leads/queries";
import type { LeadsKanban } from "./LeadsKanban";
import { LazyKanban } from "./LazyKanban";
import { CreateLeadButton } from "./CreateLeadButton";
import { CallbackStrip } from "./CallbackStrip";
import { getLeadExtras } from "@/lib/leads/board";
import { doNotCallIds } from "@/lib/leads/do-not-call";
import { firstContactByLead } from "@/lib/leads/first-contact-query";
import { minutesToFirstContact, tierAFlag } from "@/lib/leads/first-contact";
import { MAIN_STAGES } from "@/lib/leads/lifecycle";
import { MAIN_PERSON, withMain } from "@/lib/opportunities/main-contact";
import type { LeadStatusDef } from "@/lib/leads/statuses";
import { isTier } from "@/lib/leads/tier";
import { getActor } from "@/lib/actor";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { LeadsHeader } from "./queue/LeadsHeader";
import { getQueueTotal } from "./queue/queue-data";
import { LeadTable } from "./table/LeadTable";
import { parseQuery } from "./table/rows";
import { ClosedList, closedWhere } from "./closed/ClosedList";
import { currentTenantId } from "@/lib/access/current";
import { worksInTenant } from "@/lib/access/membership";

// ponytail: per-column cap (newest first) + "N / total" badge: a kanban has no
// natural page; add per-column "load more" when a column actually exceeds this.
const COLUMN_LIMIT = 50;

/** Start of the won column window: the last 30 days. */
const wonSince = () => new Date(Date.now() - 30 * 86_400_000);

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const tenantId = await currentTenantId();
  const params = await searchParams;
  const { view, page: rawPage, tier: rawTier, owner: rawOwner } = params;
  if (opensAsList(view)) return <LeadTable tenantId={tenantId} query={parseQuery(params)} />;
  const showConverted = view === "closed" || view === "converted";
  const sideView = view === "recall" || view === "lost" ? view : null;
  const parsedPage = Number.parseInt(rawPage ?? "1", 10);
  const page = Number.isFinite(parsedPage) ? Math.max(1, parsedPage) : 1;
  // Tier filter applies only to the active (kanban) view: closed list ignores it.
  const tier = isTier(rawTier) ? rawTier : null;

  // Counts power the toggle. Won (= converted to a deal) and lost leads leave
  // the active board: the "Closed" list keeps them for history.
  const [actor, users, convertedCount] = await Promise.all([
    getActor(tenantId),
    db.user.findMany({ where: { ...worksInTenant(tenantId), email: { not: { endsWith: "@system" } } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.lead.count({ where: closedWhere(tenantId) }),
  ]);

  const explicitOwner = rawOwner === "all" || users.some((u) => String(u.id) === rawOwner);
  // No owner chosen and the signed-in user owns no open lead: show everyone's queue, not an
  // empty page (Aron could not find his leads in prod, 2026-11-10). The owner filter shows "Everyone".
  const myTotal = !explicitOwner && rawOwner !== "me" && actor.userId != null ? await getQueueTotal(actor.userId) : null;
  const ownsNone = !explicitOwner && rawOwner !== "me" && (actor.userId == null || myTotal === 0);
  const ownerParam = explicitOwner ? rawOwner! : ownsNone ? "all" : "me";
  // An explicit ?owner=me without a resolved user sees nothing (-1), never everyone.
  const assignedToId = ownerParam === "all" ? null : ownerParam === "me" ? (actor.userId ?? -1) : Number(ownerParam);
  // Board main columns and the queue are the same set (open, recall and lost off), so one count serves both tabs
  // and follows the owner filter. Recall leads sit off the main columns and stay out of it.
  const openTotal = ownerParam === "me" && myTotal != null ? myTotal : await getQueueTotal(assignedToId);

  const viewHref = (v: string) => `/leads?view=${v}${explicitOwner || rawOwner === "me" ? `&owner=${ownerParam}` : ""}`;
  const header = (
    props: Pick<React.ComponentProps<typeof LeadsHeader>, "view" | "help" | "owner" | "tier" | "sideHref">,
  ) => <LeadsHeader {...props} openCount={openTotal} ownerHref={ownerHref} viewHref={viewHref} closedCount={convertedCount} />;
  // Owner links keep the view and, on the board, the tier and side filters.
  const ownerHref = (key: string) => {
    const q = new URLSearchParams();
    q.set("view", sideView ?? "board");
    if (tier) q.set("tier", tier);
    q.set("owner", key);
    return `/leads?${q.toString()}`;
  };
  const ownerHelp = ownsNone ? "No open opportunity is yours, so everyone's are shown." : undefined;

  if (showConverted) {
    return (
      <>
        <PageHeader at="/leads" main={<CreateLeadButton />} />
        <Sheet pad>
          {header({ view: "closed" })}
          <ClosedList page={page} total={convertedCount} />
        </Sheet>
      </>
    );
  }

  const [statuses, scriptVariants] = await Promise.all([
    getLeadStatuses(tenantId),
    getScriptVariants(tenantId),
  ]);
  // Fall back to the first configured column, never to a key with no column:
  // a tenant can end up with zero isInitial statuses (unchecking it at /leads/setup
  // clears the flag without electing a replacement), and orphaned leads must still land.
  const allStatuses = statuses;
  const mainStatuses = allStatuses.filter((s) => (MAIN_STAGES as readonly string[]).includes(s.key));
  const sideDef: LeadStatusDef | null = sideView
    ? allStatuses.find((s) => s.key === sideView) ?? {
        key: sideView, label: sideView === "recall" ? "Paused" : "Lost", color: "#8b8b9a", position: 99, // design-allow: user data colour (stage fallback)
        isInitial: false, isTerminal: sideView === "lost", isCommitment: false, description: null,
      }
    : null;
  const boardStatuses = sideDef ? [sideDef] : mainStatuses;
  const initialKey = mainStatuses.find((s) => s.isInitial)?.key ?? mainStatuses[0]?.key ?? "new";
  const ACTIVE = {
    tenantId, convertedDealId: null,
    outcome: sideView === "lost" ? "lost" : "open",
    ...(tier ? { tier } : {}),
    ...(assignedToId != null ? { assignedToId } : {}),
  };
  const knownKeys = allStatuses.map((s) => s.key);
  // A lead whose status was deleted at /leads/setup has no column: it lands in
  // the entry column instead of vanishing from the board (which would make the
  // "Active · N" count disagree with the sum of the columns).
  const colWhere = (key: string) =>
    sideView === "lost" ? ACTIVE
    : sideView ? { ...ACTIVE, status: key }
    // Won leads are closed (outcome won, converted to a Deal) but keep their column.
    // Last 30 days only, so the column does not fill with old deals; older ones live in Closed.
    : key === "won" ? { tenantId, status: "won", closedAt: { gte: wonSince() }, ...(tier ? { tier } : {}), ...(assignedToId != null ? { assignedToId } : {}) }
    : key === initialKey
      ? { ...ACTIVE, OR: [{ status: key }, { status: null }, { status: { notIn: knownKeys } }] }
      : { ...ACTIVE, status: key };

  // One bounded query per column (newest first). Never an unbounded findMany.
  // ponytail: under the cap, rows.length IS the total: the COUNT only fires for a
  // capped column, and pays a serial round trip when it does. Fine at ~2ms (fra1);
  // if several columns ever sit at the cap, pair it back into the findMany's Promise.all.
  const perColumn = await Promise.all(
    boardStatuses.map(async (st) => {
      const rows = await db.lead.findMany({
        where: colWhere(st.key),
        include: {
          company: { select: { id: true, name: true } },
          assignedTo: { select: { name: true } },
          people: MAIN_PERSON,
          contact: {
            select: {
              id: true, phone: true, email: true,
              person: { select: { id: true, firstName: true, lastName: true, phone: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: COLUMN_LIMIT,
      });
      const total =
        rows.length < COLUMN_LIMIT ? rows.length : await db.lead.count({ where: colWhere(st.key) });
      return { key: st.key, rows, total };
    }),
  );
  const leads = perColumn.flatMap((c) => c.rows).map(withMain);
  const columnTotals = Object.fromEntries(perColumn.map((c) => [c.key, c.total]));
  const leadRefs = leads.map((l) => ({ id: l.id, companyId: l.companyId, personId: l.contact?.person?.id ?? null, createdAt: l.createdAt }));
  const [extras, firstContacts, held] = await Promise.all([
    getLeadExtras(tenantId, leadRefs),
    firstContactByLead(tenantId, leadRefs),
    doNotCallIds(tenantId),
  ]);
  const now = new Date();

  const leadsForClient = leads.map((l) => ({
    ...l,
    firstContactMin: minutesToFirstContact(l.createdAt, firstContacts.get(l.id) ?? null),
    tierFlag: tierAFlag(l.tier, l.createdAt, firstContacts.get(l.id) ?? null, now),
    // Same normalization as colWhere, so the client renders the card in the
    // column the server counted it in.
    status: sideView ?? (l.status && knownKeys.includes(l.status) ? l.status : initialKey),
    estimatedValue: l.estimatedValue != null ? Number(l.estimatedValue) : null,
    owner: l.assignedTo?.name ?? null,
    customFields: (l.customFields ?? null) as Record<string, unknown> | null,
    lastContactAt: extras.get(l.id)?.lastContactAt ?? null,
    callbackDueAt: extras.get(l.id)?.callbackDueAt ?? null,
    // The reply waits for a check: the card says so, and shows no call to be late with.
    ...(held.includes(l.id) ? { held: true, tierFlag: null, nextAction: null, nextDue: null, callbackDueAt: null } : {}),
  }));

  // Seed from the current params, touch only our key.
  const hrefWith = (key: "tier" | "view", value: string | null) => {
    const q = new URLSearchParams();
    if (tier) q.set("tier", tier);
    q.set("view", sideView ?? "board");
    if (ownerParam !== "me") q.set("owner", ownerParam);
    if (value) q.set(key, value); else q.delete(key);
    return `/leads?${q.toString()}`;
  };

  return (
    <>
      <PageHeader at="/leads" main={<CreateLeadButton />} />
      <Sheet pad>
      {header({
        view: sideView ?? "board",
        help: ownerHelp,
        owner: { current: ownerParam, users },
        tier: { current: tier, href: (t) => hrefWith("tier", t) },
        sideHref: (v) => hrefWith("view", v),
      })}
      <CallbackStrip userId={actor.userId} />

      <LazyKanban
        statuses={boardStatuses}
        sideView={sideView}
        leads={serializeDates(leadsForClient) as Parameters<typeof LeadsKanban>[0]["leads"]}
        columnTotals={columnTotals}
        columnLimit={COLUMN_LIMIT}
        scriptVariants={scriptVariants}
      />
      </Sheet>
    </>
  );
}
