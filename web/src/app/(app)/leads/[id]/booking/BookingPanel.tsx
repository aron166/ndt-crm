"use client";

import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { BOOKING_KINDS, BOOKING_KIND_LABEL, type BookingKind } from "@/lib/booking/priority";
import { fmtDate, gridRows } from "./booking-view";
import { MachineDayGrid } from "./MachineDayGrid";
import { ManualTimeCheck } from "./ManualTimeCheck";
import { SitePicker } from "./SitePicker";
import { SlotCard } from "./SlotCard";
import { keyOf, useBooking, type BookingInput } from "./useBooking";
import css from "./booking.module.css";

/** Where, what kind, the free times, and one button to book. */
export function BookingPanel({ kinds = BOOKING_KINDS, ...input }: BookingInput & { kinds?: readonly BookingKind[] }) {
  const { leadOpen, workId } = input;
  const b = useBooking(input);
  const {
    siteLoaded, siteError, settlement, siteSource, address, setAddress, changing, setChanging, kind, days, setDays, setPlan, plan, now, old, asks, undecided, replaceTaskId, loading, searchError, result, cards, extra, conflict, selectedKey, setSelectedKey, probes, pending, bookError, booked, allCards, selected, machines, machineOf, pick, book, pickBundle
  } = b;
  if (!leadOpen) {
    return (
      <section className={css.panel} aria-label="Book a time">
        <span className={css.muted}>{workId != null ? "This job is over." : "A closed lead cannot be booked."}</span>
      </section>
    );
  }

  if (booked) {
    return (
      <section className={css.panel} aria-label="Book a time">
        <span className={css.ok} role="status">Booked: {booked}. The task was created.</span>
      </section>
    );
  }

  const showPicker = siteLoaded && (!settlement || changing);
  const grid = result && result.slots.length > 0 ? gridRows(result.from, result.slots.map((s) => s.startsAt)) : [];

  return (
    <section className={css.panel} aria-label="Book a time">

      {!siteLoaded && <div className={css.skeleton} style={{ height: 44 }} aria-busy="true" />}
      {siteError && <span className={css.err} role="alert">{siteError}</span>}
      {settlement && (
        <div className={css.stack}>
          <div className={css.row}>
            <span><strong>Site:</strong> {settlement.name}, {settlement.county}</span>
            {siteSource !== "company_address_assumed" && <span className={css.muted}>given by the customer</span>}
            {!changing && <button type="button" className={css.link} onClick={() => setChanging(true)}>Other site</button>}
          </div>
          {siteSource === "company_address_assumed" && <span className={css.muted}>Assumed from the company address, confirm on the call</span>}
        </div>
      )}
      {showPicker && <SitePicker required={!settlement} onPick={pick} onCancel={() => setChanging(false)} />}
      {settlement && (
        <TextInput label="Address" isOptional value={address} onChange={(v) => setAddress(v.slice(0, 500))} autoComplete="off" />
      )}

      {/* One control: a segmented row on wide screens, a stack of large rows on a phone (CSS only). */}
      {old && !asks && <span className={css.muted} role="status">{old.at <= now ? "The earlier time will be closed as missed. If it took place, mark it done in tasks first." : "The new time replaces the current one."}</span>}
      {kinds.length > 1 && <div className={css.field}>
        <span id="booking-kind-label">Booking type</span>
        <div className={css.kinds} role="group" aria-labelledby="booking-kind-label">
          {kinds.map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} className={css.kind} onClick={() => b.chooseKind(k)}>
              {BOOKING_KIND_LABEL[k]}
            </button>
          ))}
        </div>
      </div>}

      {asks && old && (
        <div className={css.field} role="group" aria-label="The current time">
          <p className={css.booked}>Already booked: <strong>{fmtDate(new Date(old.at).toISOString())}</strong></p>
          <div className={css.kinds}>
            <button type="button" aria-pressed={plan === "move"} className={css.kind} onClick={() => setPlan("move")}>Move it</button>
            <button type="button" aria-pressed={plan === "add"} className={css.kind} onClick={() => setPlan("add")}>One more visit</button>
          </div>
        </div>
      )}

      {!undecided && <>
      {loading && (
        <div className={css.stack} aria-busy="true" aria-label="Searching">
          <div className={css.skeleton} style={{ height: 330 }} />
          <div className={css.skeleton} style={{ height: 240 }} />
        </div>
      )}
      {searchError && <span className={css.err} role="alert">{searchError}</span>}

      {result && result.slots.length === 0 && (
        <div className={css.stack}>
          <span role="status">No free time for this site within {days} days.</span>
          {days < 60 && <Button variant="secondary" label="Search 60 days" onClick={() => setDays(60)} />}
        </div>
      )}

      {result && result.slots.length > 0 && (
        <MachineDayGrid rows={grid} slots={result.slots} probes={probes} selectedKey={selectedKey} keyOf={keyOf} onSelect={b.chooseSlot} />
      )}

      {conflict && (
        <strong role="status">
          {allCards.length > 0 ? "The day changed in the meantime, here are the new options:" : "The day changed in the meantime and no free time is left. Choose another day or site."}
        </strong>
      )}
      {allCards.length > 0 && (
        <div className={css.stack} role="group" aria-label="Suggestions">
          {allCards.map((s) => {
            const rank = s === extra ? undefined : cards.indexOf(s) + 1;
            const m = machineOf(s.machineId);
            return (
              <SlotCard
                key={keyOf(s)}
                slot={s}
                rank={rank}
                selected={selectedKey === keyOf(s)}
                onSelect={() => setSelectedKey(keyOf(s))}
                baseName={m?.base.name ?? "Base"}
                machineName={machines.length > 1 ? m?.name : undefined}
                onPickBundle={pickBundle}
              />
            );
          })}
        </div>
      )}

      {settlement && allCards.length > 0 && (
        <div className={css.stack}>
          <Button
            variant="primary"
            size="lg"
            width="100%"
            label={selected ? `Book ${fmtDate(selected.startsAt)}` : "Book"}
            isDisabled={!selected}
            isLoading={pending}
            onClick={() => selected && book({ startsAt: selected.startsAt, machineId: selected.machineId }, "main")}
          />
          {bookError?.from === "main" && <span className={css.err} role="alert">{bookError.msg}</span>}
          <span className={css.muted}>Only free times are shown. For a time of your own, open Another time.</span>
        </div>
      )}

      {settlement && (
        <ManualTimeCheck
          // Remount on a new site or kind: drops a result checked for the old one, and any check still in flight.
          key={`${settlement.id}:${kind}:${siteSource}`}
          search={{ settlementId: settlement.id, kind, siteSource, ...(replaceTaskId != null ? { excludeTaskId: replaceTaskId } : {}) }}
          machines={machines}
          onBook={(a) => book(a, "manual")}
          pending={pending}
          bookError={bookError?.from === "manual" ? bookError.msg : null}
        />
      )}
      </>}
    </section>
  );
}
