"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { isSiteVisit, type BookingKind } from "@/lib/booking/priority";
import type { Visit } from "@/lib/leads/next-move";
import { getLeadSite, postBooking, postCheck, postSlots, type BundleHintDto, type RankedSlotDto, type SettlementDto, type SiteSource, type SlotsResultDto } from "./booking-api";
import { budapestIso, dayKeyOf, fmtDate, gridRows } from "./booking-view";
import type { Probe } from "./MachineDayGrid";
import type { BookArgs } from "./ManualTimeCheck";

export const keyOf = (s: { machineId: number; startsAt: string }) => `${s.machineId}@${s.startsAt}`;
const MAX_PROBES = 7;

export interface BookingInput {
  /** The open visits of this kind at this moment: the one a booking takes the place of, and those that stay. */
  openFor?: (kind: BookingKind, now: number) => { old: Visit | null; keep: number[] };
  /** The stage step a booking of this kind is. */
  eventFor?: (kind: BookingKind) => string | undefined;
  /** The visit is for this job, not for the sale. */
  workId?: number;
  leadId: number;
  leadOpen: boolean;
  initialKind?: BookingKind;
  onBooked?: (kind: BookingKind, taskId: number) => void;
}

/** Finding a time and booking it: the site, the search, what is chosen, and the write. */
export function useBooking({ leadId, workId, leadOpen, initialKind = "single_machine_demo", onBooked, openFor, eventFor }: BookingInput) {
  const router = useRouter();
  const [siteLoaded, setSiteLoaded] = useState(false);
  const [siteError, setSiteError] = useState<string | null>(null);
  const [settlement, setSettlement] = useState<SettlementDto | null>(null);
  const [siteSource, setSiteSource] = useState<SiteSource>("stated");
  const [address, setAddress] = useState("");
  const [changing, setChanging] = useState(false);
  const [kind, setKind] = useState<BookingKind>(initialKind);
  const [days, setDays] = useState(21);
  // The visit being moved must not block its own new time.
  // The clock of the panel, not of the page: the old visit's time can pass while this is open.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const { old, keep } = openFor?.(kind, now) ?? { old: null, keep: [] };
  // A job can take more days, so for one still ahead the person says it: moved, or one more. No times until then.
  const [plan, setPlan] = useState<"move" | "add" | null>(null);
  const asks = isSiteVisit(kind) && old != null && old.at > now;
  const undecided = asks && plan === null;
  const adding = isSiteVisit(kind) && plan === "add";
  const replaceTaskId = old && !adding ? old.id : null;
  const keepTaskIds = old && adding ? [old.id, ...keep] : keep;
  const event = eventFor?.(kind);

  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [result, setResult] = useState<SlotsResultDto | null>(null);
  const [cards, setCards] = useState<RankedSlotDto[]>([]);
  const [extra, setExtra] = useState<RankedSlotDto | null>(null);
  const [conflict, setConflict] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [probes, setProbes] = useState<Record<string, Probe | undefined>>({});

  const [pending, setPending] = useState(false);
  const [bookError, setBookError] = useState<{ from: "main" | "manual"; msg: string } | null>(null);
  const [booked, setBooked] = useState<string | null>(null);
  const run = useRef(0);

  // 1. site prefill (only for open leads)
  useEffect(() => {
    if (!leadOpen) return;
    let stale = false;
    getLeadSite(leadId).then((r) => {
      if (stale) return;
      if (!r.ok) setSiteError(r.error);
      else {
        setSettlement(r.data.settlement);
        setAddress(r.data.address ?? "");
        setSiteSource(r.data.source ?? "stated");
      }
      setSiteLoaded(true);
    });
    return () => {
      stale = true;
    };
  }, [leadId, leadOpen]);

  // 2. search whenever site, kind or days change
  useEffect(() => {
    if (!leadOpen || !settlement || undecided) return;
    const id = ++run.current;
    const moving = replaceTaskId != null ? { excludeTaskId: replaceTaskId } : {};
    // Reset in a microtask: the lint rule forbids synchronous setState in an effect body.
    queueMicrotask(() => {
      if (id !== run.current) return;
      setLoading(true);
      setSearchError(null);
      setResult(null);
      setProbes({});
      setExtra(null);
      setConflict(false);
      // Old cards would keep a live book button for a slot never proposed for this site or kind.
      setCards([]);
      setSelectedKey(null);
    });
    postSlots({ settlementId: settlement.id, kind, siteSource, count: 3, days, ...moving }).then(async (r) => {
      if (id !== run.current) return;
      setLoading(false);
      if (!r.ok) {
        setCards([]);
        setSearchError(r.status === 409 ? "No bookable machine is set up." : r.error);
        return;
      }
      setResult(r.data);
      setCards(r.data.slots);
      setSelectedKey(r.data.slots[0] ? keyOf(r.data.slots[0]) : null);
      // shortcut: one 09:00 probe per day, upgrade when the API returns per-day verdicts.
      const taken = new Set(r.data.slots.map((s) => dayKeyOf(s.startsAt)));
      const probeDays = gridRows(r.data.from, r.data.slots.map((s) => s.startsAt)).filter((d) => !taken.has(d.key)).slice(0, MAX_PROBES);
      if (r.data.slots.length === 0) return;
      setProbes(Object.fromEntries(probeDays.map((d) => [d.key, "loading" as const])));
      await Promise.all(
        probeDays.map(async (d) => {
          const c = await postCheck({ settlementId: settlement.id, kind, siteSource, startsAt: budapestIso(d.key, "09:00"), ...moving });
          if (id === run.current) setProbes((p) => ({ ...p, [d.key]: c.ok ? c.data : "error" }));
        }),
      );
    });
  }, [leadOpen, settlement, kind, siteSource, days, replaceTaskId, undecided]);

  const allCards = extra ? [extra, ...cards.filter((c) => keyOf(c) !== keyOf(extra))] : cards;
  const selected = allCards.find((c) => keyOf(c) === selectedKey) ?? null;
  const machines = result?.machines ?? [];
  const machineOf = (id: number) => machines.find((m) => m.id === id);

  const pick = (s: SettlementDto) => {
    setSettlement(s);
    setSiteSource("stated");
    setChanging(false);
    setDays(21);
  };

  async function book(a: BookArgs, from: "main" | "manual") {
      if (!settlement) return;
      setPending(true);
      setBookError(null);
      const r = await postBooking({
        ...(workId != null ? { workId } : { leadId }),
        settlementId: settlement.id,
        siteSource,
        ...(address.trim() ? { siteAddress: address.trim() } : {}),
        startsAt: a.startsAt,
        kind,
        ...(a.machineId ? { machineId: a.machineId } : {}),
        ...(a.overrideReason ? { overrideReason: a.overrideReason } : {}),
        ...(replaceTaskId != null ? { replaceTaskId } : {}),
        ...(keepTaskIds.length > 0 ? { keepTaskIds } : {}),
        ...(event ? { event } : {}),
      });
      setPending(false);
      if (r.ok) {
        setBooked(fmtDate(a.startsAt));
        onBooked?.(kind, r.data.taskId);
        router.refresh();
      } else if (r.status === 409 && r.check) {
        setConflict(true);
        setExtra(null);
        setCards(r.check.alternatives);
        setSelectedKey(r.check.alternatives[0] ? keyOf(r.check.alternatives[0]) : null);
      } else setBookError({ from, msg: r.error });
  }

  async function pickBundle(b: BundleHintDto) {
    if (!settlement || !b.suggestedStart) return;
    const r = await postCheck({ settlementId: settlement.id, kind, siteSource, startsAt: b.suggestedStart, ...(replaceTaskId != null ? { excludeTaskId: replaceTaskId } : {}), ...(b.suggestedMachineId ? { machineId: b.suggestedMachineId } : {}) });
    if (!r.ok) return setBookError({ from: "main", msg: r.error });
    const m = r.data.machines.find((x) => x.machineId === r.data.bestMachineId);
    if (!r.data.feasible || !m) return setBookError({ from: "main", msg: "This suggested time can no longer be booked." });
    const slot: RankedSlotDto = { ...m, cost: 0, reason: "same_trip", bundles: r.data.bundles };
    setExtra(slot);
    setSelectedKey(keyOf(slot));
  }

  return {
    siteLoaded, siteError, settlement, siteSource, address, setAddress, changing, setChanging, kind, days, setDays, setPlan, plan, now, old, asks, undecided, replaceTaskId,
    loading, searchError, result, cards, extra, conflict, selectedKey, setSelectedKey, probes, pending, bookError, booked, allCards, selected, machines, machineOf, pick, book, pickBundle,
    chooseKind: (k: BookingKind) => { setKind(k); setDays(21); },
    /** A block of the day grid was tapped: its card is back among the suggestions. */
    chooseSlot: (s: RankedSlotDto) => { if (!result) return; setExtra(null); setCards(result.slots); setConflict(false); setSelectedKey(keyOf(s)); },
  };
}
