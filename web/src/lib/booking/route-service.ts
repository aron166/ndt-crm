import { z } from "zod";
import { familyFirst } from "@/lib/names";
import { db } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { audit, type AuditOptions } from "@/lib/audit";
import { answersFrom } from "@/lib/leads/qualification";
import { isBookingKind, isSiteVisit, type BookingKind } from "./priority";
import { bookingConfigFromSettings, visitMinutes, type BookingConfig } from "./config";
import { checkPlacement } from "./feasibility";
import { nearbyBookings } from "./bundles";
import { bestOnDay, proposeRouteSlots, type RouteSlotsInput } from "./route-slots";
import { addDays, addWorkingDays, atLocal, localDay } from "./time";
import { straightLineSource, type DriveTimeSource, type Place } from "./travel";
import { resolveDemoHost } from "./queries";
import { sendBookingConfirmation } from "./confirmation";
import { reportError } from "@/lib/report-error";
import { stampActor } from "@/lib/leads/actor-stamp";
import { findTransition } from "@/lib/leads/lifecycle";
import { getLeadTransitions } from "@/lib/leads/queries";
import { changeLeadStatus, lockLead, visitBooked } from "@/lib/leads/service";
import { lockWork } from "@/lib/work/service";
import { isFinished } from "@/lib/work/work";
import { syncLeadCallbackEvents } from "@/lib/integrations/google-calendar";
import type { BundleHint, Flag, Machine, PlacementResult, RankedSlot, RouteStop } from "./route-types";
import { MAIN_PERSON, withMain } from "@/lib/opportunities/main-contact";

/**
 * W8b route-aware booking: the DB side. Every query here is tenant-scoped; the
 * math is the pure modules next door. The /api/booking routes are thin
 * wrappers over these functions and do the auth check first.
 */

/** Slice 1 drive source. Slice 2 (N4) swaps in the OSRM matrix with the band as fallback. */
const drive: DriveTimeSource = straightLineSource;

export const SITE_SOURCES = ["stated", "permit", "tender", "premises", "company_address_assumed"] as const;
export type SiteSource = (typeof SITE_SOURCES)[number];

export interface SettlementOut extends Place {
  name: string;
  county: string;
  district: number | null;
  postcodes: string[];
}

/** The plain client or a transaction: the booking write runs its check on the transaction's own connection (pool max 3). */
type Client = typeof db | Prisma.TransactionClient;

const settlementSelect = { id: true, name: true, county: true, district: true, lat: true, lng: true, postcodes: true } as const;

// ── Settlements (reference data, not tenant-owned) ─────────────────────────

export async function searchSettlements(q: string, limit = 15): Promise<SettlementOut[]> {
  const term = q.trim();
  if (/^\d{4}$/.test(term)) {
    return db.huSettlement.findMany({ where: { postcodes: { has: term } }, select: settlementSelect, take: limit });
  }
  if (term.length < 2) return [];
  return db.huSettlement.findMany({
    where: { name: { startsWith: term, mode: "insensitive" } },
    select: settlementSelect,
    orderBy: [{ name: "asc" }, { district: "asc" }],
    take: limit,
  });
}

export async function getSettlement(id: number, c: Client = db): Promise<SettlementOut | null> {
  return c.huSettlement.findUnique({ where: { id }, select: settlementSelect });
}

// ── Machines and config ────────────────────────────────────────────────────

export interface MachineOut extends Machine {
  base: SettlementOut;
}

/** Bookable equipment of this tenant that has a base. Ordered by id: the first one also carries pre-W8b bookings. */
export async function loadMachines(tenantId: number, c: Client = db): Promise<MachineOut[]> {
  const rows = await c.equipment.findMany({
    where: { tenantId, bookable: true, baseSettlementId: { not: null } },
    select: { id: true, name: true, baseSettlement: { select: settlementSelect } },
    orderBy: { id: "asc" },
  });
  return rows.flatMap((r) => (r.baseSettlement ? [{ id: r.id, name: r.name, base: r.baseSettlement }] : []));
}

export async function loadBookingConfig(tenantId: number, c: Client = db): Promise<BookingConfig> {
  const tenant = await c.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
  return bookingConfigFromSettings(tenant?.settings);
}

// ── Timeline ───────────────────────────────────────────────────────────────

/**
 * Every open on-site booking of the tenant in [from, to), on every machine,
 * whoever is assigned. A pre-W8b booking (booking_kind set, no machine) sits on
 * the first machine: there was one machine when it was made.
 */
export async function loadRouteStops(
  tenantId: number,
  /** ALL the tenant's machines, not a filtered list: the first one carries pre-W8b bookings. */
  machines: Machine[],
  cfg: BookingConfig,
  from: Date,
  to: Date,
  c: Client = db,
): Promise<RouteStop[]> {
  if (machines.length === 0) return [];
  const rows = await c.task.findMany({
    where: {
      tenantId,
      startsAt: { gte: from, lt: to },
      status: { notIn: ["done", "cancelled"] },
      OR: [{ equipmentId: { not: null } }, { bookingKind: { not: null } }],
    },
    select: {
      id: true, title: true, startsAt: true, estimatedMinutes: true, bookingKind: true, equipmentId: true, leadId: true,
      siteSettlement: { select: { id: true, name: true, lat: true, lng: true } },
    },
  });
  return rows
    .filter((r): r is typeof r & { startsAt: Date } => r.startsAt !== null)
    .map((r) => ({
      id: r.id,
      machineId: r.equipmentId ?? machines[0].id,
      startsAt: r.startsAt,
      minutes: r.estimatedMinutes && r.estimatedMinutes > 0 ? r.estimatedMinutes : visitMinutes(cfg, r.bookingKind),
      place: r.siteSettlement,
      title: r.title,
      kind: r.bookingKind,
      leadId: r.leadId,
    }));
}

// ── Lead site prefill ──────────────────────────────────────────────────────

export interface LeadSite {
  settlement: SettlementOut | null;
  address: string | null;
  source: SiteSource | null;
}

/**
 * Where a lead's job probably is, before anybody asks: the postcode the lead
 * gave (stated), else the company's operating or registered address (assumed,
 * the UI must ask to confirm it on the call). Null when nothing matches.
 */
export async function leadSite(tenantId: number, leadId: number): Promise<LeadSite | null> {
  const lead = await db.lead.findFirst({
    where: { id: leadId, tenantId },
    select: {
      qualification: true,
      company: { select: { zipCode: true, city: true, address: true, siteZip: true, siteCity: true, siteStreet: true } },
    },
  });
  if (!lead) return null;
  const postcode = answersFrom(lead.qualification).postcode?.match(/\b\d{4}\b/)?.[0];
  if (postcode) {
    const s = await uniqueByPostcode(postcode);
    if (s) return { settlement: s, address: null, source: "stated" };
  }
  const c = lead.company;
  for (const [zip, city, street] of [[c?.siteZip, c?.siteCity, c?.siteStreet], [c?.zipCode, c?.city, c?.address]]) {
    const s = await settlementFor(zip, city);
    if (s) return { settlement: s, address: street ?? null, source: "company_address_assumed" };
  }
  return { settlement: null, address: null, source: null };
}

/** 335 postcodes are shared by several villages: only an unambiguous one may prefill a site. */
async function uniqueByPostcode(pc: string): Promise<SettlementOut | null> {
  const hits = await searchSettlements(pc, 2);
  return hits.length === 1 ? hits[0] : null;
}

async function settlementFor(zip?: string | null, city?: string | null): Promise<SettlementOut | null> {
  const pc = zip?.match(/\b\d{4}\b/)?.[0];
  if (pc) {
    const s = await uniqueByPostcode(pc);
    if (s) return s;
  }
  const name = city?.trim();
  if (!name) return null;
  // Only an unambiguous exact name: two villages share many names, Budapest has 23 districts.
  const hits = await db.huSettlement.findMany({ where: { name: { equals: name, mode: "insensitive" } }, select: settlementSelect, take: 2 });
  return hits.length === 1 ? hits[0] : null;
}

// ── Slots and checks ───────────────────────────────────────────────────────

export const routeQuerySchema = z.object({
  settlementId: z.number().int().positive().nullable(),
  kind: z.string().refine(isBookingKind, "Ismeretlen foglalástípus").nullable().optional(),
  minutes: z.number().int().min(15).max(600).optional(),
  /** Only this machine; omitted = any free machine. */
  machineId: z.number().int().positive().optional(),
  /** Moving an existing booking: leave it out of the timeline. */
  excludeTaskId: z.number().int().positive().optional(),
  /** "Site from the company address": every result carries site_assumed. */
  siteSource: z.enum(SITE_SOURCES).optional(),
});

export const slotsQuerySchema = routeQuerySchema.extend({
  /** The day the customer wants (ISO date or instant); default = earliest allowed. */
  wanted: z.coerce.date().optional(),
  urgent: z.boolean().optional(),
  days: z.number().int().min(1).max(60).optional(),
  count: z.number().int().min(1).max(20).optional(),
});

export const checkQuerySchema = routeQuerySchema.extend({ startsAt: z.coerce.date() });

interface Prepared {
  cfg: BookingConfig;
  /** Machines to place on (filtered by machineId). */
  machines: MachineOut[];
  /** Every machine of the tenant, for loading the timeline. */
  allMachines: MachineOut[];
  place: SettlementOut | null;
  kind: BookingKind | null;
  minutes: number;
}

type Fail = { error: string; status: number };

async function prepare(tenantId: number, q: z.infer<typeof routeQuerySchema>, c: Client): Promise<Prepared | Fail> {
  const [cfg, allMachines, place] = await Promise.all([
    loadBookingConfig(tenantId, c),
    loadMachines(tenantId, c),
    q.settlementId != null ? getSettlement(q.settlementId, c) : Promise.resolve(null),
  ]);
  if (q.settlementId != null && !place) return { error: "Ismeretlen település", status: 400 };
  if (allMachines.length === 0) return { error: "Nincs foglalható gép beállítva", status: 409 };
  const machines = q.machineId != null ? allMachines.filter((m) => m.id === q.machineId) : allMachines;
  if (machines.length === 0) return { error: "Ismeretlen gép", status: 400 };
  const kind = (q.kind ?? null) as BookingKind | null;
  return { cfg, machines, allMachines, place, kind, minutes: q.minutes ?? visitMinutes(cfg, kind) };
}

/** Start of tomorrow, Budapest: no same-day bookings (as the existing proposer). */
function tomorrow(now: Date): Date {
  return atLocal(addDays(localDay(now), 1), 0);
}

function timelineWindow(cfg: BookingConfig, from: Date, days: number): [Date, Date] {
  // Bundles look bundleWindowWorkingDays either side; two calendar days per working day is a safe cover.
  const pad = cfg.bundleWindowWorkingDays * 2 + 2;
  return [atLocal(addDays(localDay(from), -pad), 0), atLocal(addDays(localDay(from), days + pad), 0)];
}

function withSiteFlag<T extends { flags: Flag[] }>(r: T, assumed: boolean): T {
  return assumed ? { ...r, flags: [...r.flags, { code: "site_assumed", severity: "warn" }] } : r;
}

export interface SlotsResult {
  site: SettlementOut | null;
  kind: BookingKind | null;
  minutes: number;
  from: Date;
  machines: MachineOut[];
  slots: RankedSlot[];
}

/** Ranked, feasible-only proposals: the user never sees a slot the machine cannot make. */
export async function proposeSlotsFor(
  tenantId: number,
  q: z.infer<typeof slotsQuerySchema>,
  now = new Date(),
  c: Client = db,
): Promise<SlotsResult | Fail> {
  const p = await prepare(tenantId, q, c);
  if ("error" in p) return p;
  const notBefore = tomorrow(now);
  const lead = p.kind ? p.cfg.minLeadWorkingDaysByKind[p.kind] ?? 0 : 0;
  const leadDay = atLocal(addWorkingDays(localDay(now), lead), 0);
  let from = leadDay > notBefore ? leadDay : notBefore;
  // A customer who wants a later day gets slots from that day on, not three earlier ones.
  if (q.wanted) {
    const wantedStart = atLocal(localDay(q.wanted), 0);
    if (wantedStart > from) from = wantedStart;
  }
  const days = q.days ?? 21;
  const [winFrom, winTo] = timelineWindow(p.cfg, from, days);
  const stops = await loadRouteStops(tenantId, p.allMachines, p.cfg, winFrom, winTo, c);
  const slots = proposeRouteSlots({
    place: p.place, minutes: p.minutes, machines: p.machines, stops, from, days, count: q.count ?? 3,
    cfg: p.cfg, drive, wanted: q.wanted, urgent: q.urgent, excludeId: q.excludeTaskId, notBefore,
  });
  const assumed = q.siteSource === "company_address_assumed";
  return { site: p.place, kind: p.kind, minutes: p.minutes, from, machines: p.machines, slots: slots.map((s) => withSiteFlag(s, assumed)) };
}

export interface CheckResult {
  site: SettlementOut | null;
  kind: BookingKind | null;
  minutes: number;
  startsAt: Date;
  /** True when at least one machine can take it. */
  feasible: boolean;
  /** The machine to book: the feasible one that adds the least driving, else null. */
  bestMachineId: number | null;
  /** One result per machine considered, with every factor (legs, day stops, drive, flags). */
  machines: (PlacementResult & { machineName: string })[];
  bundles: BundleHint[];
  /** When nothing fits: the best feasible slots from that day on, so the user is never left with only a "no". */
  alternatives: RankedSlot[];
}

/** A hand-picked time: the same factors as a proposal, never a bare error. */
export async function checkTimeFor(
  tenantId: number,
  q: z.infer<typeof checkQuerySchema>,
  now = new Date(),
  c: Client = db,
): Promise<CheckResult | Fail> {
  const p = await prepare(tenantId, q, c);
  if ("error" in p) return p;
  const [winFrom, winTo] = timelineWindow(p.cfg, q.startsAt, 7);
  const stops = await loadRouteStops(tenantId, p.allMachines, p.cfg, winFrom, winTo, c);
  const assumed = q.siteSource === "company_address_assumed";
  const results = p.machines.map((m) => ({
    ...withSiteFlag(
      checkPlacement({ id: q.excludeTaskId, machineId: m.id, startsAt: q.startsAt, minutes: p.minutes, place: p.place }, stops, m, p.cfg, drive),
      assumed,
    ),
    machineName: m.name,
  }));
  const feasibleOnes = results.filter((r) => r.feasible).sort((a, b) => a.addedDriveMinutes - b.addedDriveMinutes);
  const notBefore = tomorrow(now);
  const slotInput: RouteSlotsInput = {
    place: p.place, minutes: p.minutes, machines: p.machines, stops, from: notBefore, days: 1, count: 1,
    cfg: p.cfg, drive, excludeId: q.excludeTaskId, notBefore,
  };
  const bundles = nearbyBookings({
    place: p.place, startsAt: q.startsAt, stops, cfg: p.cfg, drive, excludeId: q.excludeTaskId,
    suggest: (d) => {
      const dayStart = atLocal(d, 0);
      const b = bestOnDay(d, { ...slotInput, from: dayStart > notBefore ? dayStart : notBefore });
      return b && { startsAt: b.startsAt, machineId: b.machineId };
    },
  });
  let alternatives: RankedSlot[] = [];
  if (feasibleOnes.length === 0) {
    const dayStart = atLocal(localDay(q.startsAt), 0);
    const altFrom = dayStart > notBefore ? dayStart : notBefore;
    const [aFrom, aTo] = timelineWindow(p.cfg, altFrom, 10);
    const altStops = aFrom >= winFrom && aTo <= winTo ? stops : await loadRouteStops(tenantId, p.allMachines, p.cfg, aFrom, aTo, c);
    alternatives = proposeRouteSlots({ ...slotInput, stops: altStops, from: altFrom, days: 10, count: 3 }).map((s) => withSiteFlag(s, assumed));
  }
  return {
    site: p.place, kind: p.kind, minutes: p.minutes, startsAt: q.startsAt,
    feasible: feasibleOnes.length > 0,
    bestMachineId: feasibleOnes[0]?.machineId ?? null,
    machines: results, bundles, alternatives,
  };
}

// ── Create a booking ───────────────────────────────────────────────────────

export const createBookingSchema = z.object({
  /** Whose visit it is: the sale, or a job (then the sale comes from the job). */
  leadId: z.number().int().positive().optional(),
  workId: z.number().int().positive().optional(),
  settlementId: z.number().int().positive(),
  siteAddress: z.string().trim().max(500).optional(),
  siteSource: z.enum(SITE_SOURCES),
  startsAt: z.coerce.date(),
  kind: z.string().refine(isBookingKind, "Ismeretlen foglalástípus"),
  minutes: z.number().int().min(15).max(600).optional(),
  machineId: z.number().int().positive().optional(),
  demoWith: z.enum(["aron", "peter"]).optional(),
  /** Required when the time fails the route check on the chosen machine (Áron 2026-11-10 decision 1). */
  overrideReason: z.string().trim().min(5).max(500).optional(),
  /** "Új időpont": the visit of this lead, ahead or missed, that the new one takes the place of. */
  replaceTaskId: z.number().int().positive().optional(),
  /** The other open visits of this kind the person knows of: they stay. One that is not named here refuses the booking. */
  keepTaskIds: z.array(z.number().int().positive()).max(50).optional(),
  /** The stage step this booking is: written with it, or neither is. */
  event: z.enum(["demo_booked", "call_meeting_booked"]).optional(),
}).refine((d) => (d.leadId == null) !== (d.workId == null) && !(d.workId != null && d.event), "Érvénytelen adat");

export interface BookingCtx {
  tenantId: number;
  userId: number;
}

export type CreateBookingResult =
  | { success: true; taskId: number; machineId: number; overridden: boolean; check: CheckResult }
  | { error: string; status: number; check?: CheckResult };

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
/** Rolls the stage step back: the booking was refused, `written` says why. */
class NotBooked extends Error {}

/**
 * Write one booking task with its site and machine. The route check runs again
 * here, on the write: a time the chosen machine cannot make is refused unless
 * the caller typed an override reason, which is stored on the task.
 */
export async function createBooking(ctx: BookingCtx, raw: unknown, auditOpts: AuditOptions = {}): Promise<CreateBookingResult> {
  const parsed = createBookingSchema.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Érvénytelen adat", status: 400 };
  const input = parsed.data;
  if (input.startsAt.getTime() < Date.now()) return { error: "Múltbeli időpontra nem lehet foglalni", status: 400 };

  const { workId } = input;
  const work = workId == null ? null : await db.work.findFirst({ where: { id: workId, tenantId: ctx.tenantId }, select: { leadId: true, kind: true, assignedToId: true } });
  if (workId != null && !work) return { error: "Job not found", status: 404 };
  if (work && (work.kind === "demo") === isSiteVisit(input.kind)) return { error: "This kind of visit does not go with this job", status: 409 };
  const lead = withMain(await db.lead.findFirst({
    where: { id: work?.leadId ?? input.leadId, tenantId: ctx.tenantId },
    select: { id: true, status: true, outcome: true, companyId: true, assignedToId: true, people: MAIN_PERSON, contact: { select: { personId: true, person: { select: { firstName: true, lastName: true } } } }, company: { select: { name: true } } },
  }));
  if (!lead) return { error: "Lead nem található", status: 404 };
  // The sale of a job is closed already; the job itself is checked under the lock below.
  if (!work && lead.outcome !== "open") return { error: "A lead lezárt: foglaláshoz előbb nyisd újra", status: 409 };

  let assignedToId = work?.assignedToId ?? lead.assignedToId ?? ctx.userId;
  if (input.demoWith) {
    const host = await resolveDemoHost(ctx.tenantId, input.demoWith);
    if (host == null) return { error: "Nincs beállítva, ki tartja a demót", status: 409 };
    assignedToId = host;
  }

  const cfg = await loadBookingConfig(ctx.tenantId);
  const p = lead.contact?.person;
  const who = lead.company?.name ?? familyFirst(p) ?? `Lead #${lead.id}`;
  const title = `${work ? work.kind !== "demo" ? "Munka" : "Demó" : isSiteVisit(input.kind) ? "Munka" : "Demó"}: ${who}`; // PROPOSAL copy
  // Check and write under one per-tenant lock: two clicks (or Áron and Péter at
  // once) must not both see a free machine. The check reads on the transaction's
  // connection; a second booking waits on the lock until the first commits.
  const write = async (tx: Tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('w8b_booking'), ${ctx.tenantId})`;
    await stampActor(tx, { userId: ctx.userId });
    if (workId != null) {
      const w = await lockWork(tx, ctx.tenantId, workId, new Date());
      if (isFinished(w.facts) || w.facts.doneAt) return { error: "This job is over, refresh the page", status: 409 };
    }
    // A job and its sale do not share visits.
    const of = { tenantId: ctx.tenantId, leadId: lead.id, workId: workId ?? null };
    const old = input.replaceTaskId == null ? null : await tx.task.findFirst({
      where: { id: input.replaceTaskId, ...of, type: "meeting", status: { in: ["created", "in_progress"] } }, select: { id: true },
    });
    if (input.replaceTaskId != null && !old) return { error: "Az időpont időközben változott, frissítsd az oldalt", status: 409 }; // PROPOSAL copy
    // Under the lock, so of two bookings at once the second one sees the first. One whose time passed blocks nothing.
    const ahead = (await tx.task.findMany({
      where: { ...of, type: "meeting", status: { in: ["created", "in_progress"] }, startsAt: { gt: new Date() } },
      select: { id: true, startsAt: true, bookingKind: true },
    })).filter((t) => (work != null || isSiteVisit(t.bookingKind) === isSiteVisit(input.kind)) && t.id !== old?.id);
    if (ahead.some((t) => !input.keepTaskIds?.includes(t.id))) return { error: "Ehhez a leadhez már van időpont, frissítsd az oldalt", status: 409 }; // PROPOSAL copy
    const check = await checkTimeFor(ctx.tenantId, {
      ...(old ? { excludeTaskId: old.id } : {}),
      settlementId: input.settlementId, startsAt: input.startsAt, kind: input.kind, minutes: input.minutes,
      machineId: input.machineId, siteSource: input.siteSource,
    }, new Date(), tx);
    if ("error" in check) return check;

    const machineId = input.machineId ?? check.bestMachineId ?? check.machines[0].machineId;
    const onMachine = check.machines.find((m) => m.machineId === machineId)!;
    // A visit typed shorter than its kind needs would hide the real visit from later checks: same rule as a red flag.
    const short = check.minutes < visitMinutes(cfg, input.kind);
    const overridden = !onMachine.feasible || short;
    if (overridden && !input.overrideReason) {
      const error = short
        ? "A megadott időtartam rövidebb, mint ami ehhez a foglalástípushoz kell: add meg az okát."
        : "Ez az időpont nem elérhető a géppel. Válassz a javasolt időpontok közül, vagy add meg az okát.";
      return { error, status: 409, check };
    }
    const task = await tx.task.create({
      data: {
        tenantId: ctx.tenantId, leadId: lead.id, workId, companyId: lead.companyId, personId: lead.contact?.personId ?? null,
        assignedToId, title, type: "meeting", category: "revenue_generating", status: "created",
        startsAt: input.startsAt, dueDate: input.startsAt, bookingKind: input.kind, estimatedMinutes: check.minutes,
        siteSettlementId: input.settlementId, siteAddress: input.siteAddress || null, siteSource: input.siteSource,
        equipmentId: machineId, overrideReason: overridden ? input.overrideReason! : null,
      },
      select: { id: true },
    });
    if (old) await tx.task.updateMany({ where: { id: old.id, tenantId: ctx.tenantId }, data: { status: "cancelled" } });
    if (workId != null) {
      const at = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", dateStyle: "medium", timeStyle: "short" }).format(input.startsAt);
      await tx.workEvent.create({ data: { tenantId: ctx.tenantId, workId, event: "booked", note: at, actorUserId: ctx.userId } });
    }
    return { task, check, machineId, overridden, replaced: old?.id ?? null, next: new Date(Math.min(input.startsAt.getTime(), ...ahead.map((t) => t.startsAt!.getTime()))) };
  };
  let out: Awaited<ReturnType<typeof write>>;
  if (input.event) {
    const to = findTransition(await getLeadTransitions(ctx.tenantId), lead.status ?? "new", input.event)?.to;
    if (!to) return { error: "A lead időközben változott, frissítsd az oldalt", status: 409 };
    const written: (typeof out)[] = [];
    try {
      const moved = await changeLeadStatus(lead.id, to, { tenantId: ctx.tenantId, userId: ctx.userId, actor: "user" }, {
        event: input.event, nextAction: to === "demo_booked" ? "Demó" : "Egyeztetés", nextDue: input.startsAt,
        ...(lead.assignedToId == null ? { ownerId: assignedToId } : {}),
        first: async (tx) => { written.push(await write(tx)); if (written[0].error !== undefined) throw new NotBooked(); },
      });
      if ("error" in moved) return { error: moved.error, status: 409 };
    } catch (err) {
      if (!(err instanceof NotBooked)) throw err;
    }
    out = written[0];
  } else {
    // The sale before everything under it, as in changeLeadStatus.
    out = await db.$transaction(async (tx) => { await lockLead(tx, ctx.tenantId, lead.id); return write(tx); }, { timeout: 15_000 });
  }
  if (out.error !== undefined) return { error: out.error, status: out.status, check: "check" in out ? out.check : undefined };
  const { task, check, machineId, overridden, replaced, next } = out;
  if (replaced) audit("task", replaced, "update", null, { status: "cancelled", replacedBy: task.id }, auditOpts);
  audit("task", task.id, "create", null, {
    title, startsAt: input.startsAt.toISOString(), bookingKind: input.kind, leadId: lead.id, ...(workId != null ? { workId } : {}),
    siteSettlementId: input.settlementId, equipmentId: machineId, overrideReason: overridden ? input.overrideReason : null,
  }, auditOpts);
  // The sale waits for its demo; the visits of any other job are nothing to it.
  if (!work || work.kind === "demo") try { await visitBooked(lead.id, ctx.tenantId, next, input.kind); } catch (err) { reportError("booking.visitBooked", err, { leadId: lead.id }); }
  await syncLeadCallbackEvents(ctx.tenantId, lead.id); // the call to arrange it is done: its calendar event goes too
  // Off unless the tenant switched it on; the booking is already written, so a failure here changes nothing.
  try { await sendBookingConfirmation(ctx.tenantId, task.id); } catch { /* never fails the booking */ }
  return { success: true, taskId: task.id, machineId, overridden, check };
}
