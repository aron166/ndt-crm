import type { Metadata } from "next";
import Link from "next/link";
import { Settings2 } from "lucide-react";
import { db } from "@/lib/db";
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
import { isTier, TIERS, TIER_LABEL } from "@/lib/leads/tier";
import { getActor } from "@/lib/actor";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { AddressFilters } from "@/components/pipeline/AddressFilters";
import { ViewSwitch } from "./ViewSwitch";
import { getQueueTotal } from "./queue/queue-data";
import { LeadTable } from "./table/LeadTable";
import { parseQuery } from "./table/rows";
import { currentTenantId } from "@/lib/access/current";
import { worksInTenant } from "@/lib/access/membership";

export const metadata: Metadata = { title: "Sales" };

// ponytail: per-column cap (newest first) + "N / total" badge: a kanban has no
// natural page; add per-column "load more" when a column actually exceeds this.
const COLUMN_LIMIT = 50;

/** The list, or with ?view=board the same opportunities as cards in their stages; ?view=recall and ?view=lost are the two that stand beside the board. */
export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const tenantId = await currentTenantId();
  const params = await searchParams;
  const { view, tier: rawTier, owner: rawOwner } = params;
  if (opensAsList(view)) return <LeadTable tenantId={tenantId} query={parseQuery(params)} />;
  const sideView = view === "recall" || view === "lost" ? view : null;
  const tier = isTier(rawTier) ? rawTier : null;

  const [actor, users] = await Promise.all([
    getActor(tenantId),
    db.user.findMany({ where: { ...worksInTenant(tenantId), email: { not: { endsWith: "@system" } } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  const explicitOwner = rawOwner === "all" || users.some((u) => String(u.id) === rawOwner);
  // No owner chosen and the signed-in user owns no open lead: show everyone's queue, not an
  // empty page (Aron could not find his leads in prod, 2026-11-10). The owner filter shows "Everyone".
  const myTotal = !explicitOwner && rawOwner !== "me" && actor.userId != null ? await getQueueTotal(actor.userId) : null;
  const ownsNone = !explicitOwner && rawOwner !== "me" && (actor.userId == null || myTotal === 0);
  const ownerParam = explicitOwner ? rawOwner! : ownsNone ? "all" : "me";
  // An explicit ?owner=me without a resolved user sees nothing (-1), never everyone.
  const assignedToId = ownerParam === "all" ? null : ownerParam === "me" ? (actor.userId ?? -1) : Number(ownerParam);

  const [statuses, scriptVariants] = await Promise.all([
    getLeadStatuses(tenantId),
    getScriptVariants(tenantId),
  ]);
  // Fall back to the first configured column, never to a key with no column:
  // a tenant can end up with zero isInitial statuses (unchecking it at /leads/setup
  // clears the flag without electing a replacement), and orphaned leads must still land.
  const allStatuses = statuses;
  // Only open ones: what was accepted is a job (Work), and stands in the list under Closed.
  const mainStatuses = allStatuses.filter((s) => s.key !== "won" && (MAIN_STAGES as readonly string[]).includes(s.key));
  const sideDef: LeadStatusDef | null = sideView
    ? allStatuses.find((s) => s.key === sideView) ?? {
        key: sideView, label: sideView === "recall" ? "Paused" : "Lost", color: "#8b8b9a", position: 99, // design-allow: user data colour (stage fallback)
        isInitial: false, isTerminal: sideView === "lost", isCommitment: false, description: null,
      }
    : null;
  const boardStatuses = sideDef ? [sideDef] : mainStatuses;
  const initialKey = mainStatuses.find((s) => s.isInitial)?.key ?? mainStatuses[0]?.key ?? "new";
  const mine = { tenantId, ...(tier ? { tier } : {}), ...(assignedToId != null ? { assignedToId } : {}) };
  const ACTIVE = { ...mine, convertedDealId: null, outcome: "open" };
  const SIDE = { recall: { ...ACTIVE, status: "recall" }, lost: { ...ACTIVE, outcome: "lost" } };
  const knownKeys = allStatuses.map((s) => s.key);
  // A lead whose status was deleted at /leads/setup has no column: it lands in
  // the entry column instead of vanishing from the board (which would make the
  // "Active · N" count disagree with the sum of the columns).
  const colWhere = (key: string) =>
    sideView ? SIDE[sideView]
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
  // Each number beside a view is what that view shows with this owner and tier.
  const [open, paused, lost] = await Promise.all([
    db.lead.count({ where: { ...ACTIVE, OR: [{ status: { in: mainStatuses.map((s) => s.key) } }, { status: null }, { status: { notIn: knownKeys } }] } }),
    db.lead.count({ where: SIDE.recall }), db.lead.count({ where: SIDE.lost }),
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

  const address = { ...(tier ? { tier } : {}), ...(explicitOwner || rawOwner === "me" ? { owner: ownerParam } : {}) };
  const viewHref = (v: string) => `/leads?${new URLSearchParams({ view: v, ...address })}`;

  return (
    <>
      <PageHeader at="/leads" main={<CreateLeadButton />} />
      <Sheet>
        <AddressFilters
          path="/leads" params={{ view: sideView ?? "board", ...address }} current={sideView ?? "board"}
          views={[{ key: "board", label: "Open", count: open, href: viewHref("board") }, { key: "recall", label: "Paused", count: paused, href: viewHref("recall") }, { key: "lost", label: "Lost", count: lost, href: viewHref("lost") }]}
          picks={[
            // Nobody chosen: your own, or everyone's when none is yours.
            { key: "owner", label: "Owner", value: ownerParam, rest: ownsNone ? "all" : "me", options: [{ value: "me", label: "Mine" }, { value: "all", label: "Everyone" }, ...users.map((u) => ({ value: String(u.id), label: u.name }))] },
            { key: "tier", label: "Tier", value: tier ?? "", options: TIERS.map((t) => ({ value: t, label: `${t}: ${TIER_LABEL[t]}` })) },
          ]}
          end={<ViewSwitch current="board" listHref="/leads" boardHref={viewHref("board")} />}
        >
          <Link href="/leads/setup" className="btn sm ghost"><Settings2 aria-hidden />Stages</Link>
        </AddressFilters>
        <CallbackStrip userId={actor.userId} />
        <LazyKanban
          key={`${sideView}-${ownerParam}-${tier}`}
          statuses={boardStatuses}
          leads={serializeDates(leadsForClient) as Parameters<typeof LeadsKanban>[0]["leads"]}
          columnTotals={columnTotals}
          columnLimit={COLUMN_LIMIT}
          scriptVariants={scriptVariants}
        />
      </Sheet>
    </>
  );
}
