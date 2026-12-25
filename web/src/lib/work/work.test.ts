import { describe, expect, it } from "vitest";
import { dueAfter, dueOf, isFinished, lastStep, placeLabel, placeOf, stepOf, whatIs, workMoves, WORK_KINDS, type WorkFacts } from "./work";

const at = (d: number) => new Date(Date.UTC(2027, 0, d, 9));
const job = (o: Partial<WorkFacts> = {}): WorkFacts => ({
  kind: "service", net: 480_000, nextDue: at(5), startedAt: null, doneAt: null, cancelledAt: null, invoicedAt: null, paymentDue: null, paidAt: null, visitAt: null, ...o,
});
const labels = (o: Partial<WorkFacts> = {}) => { const m = workMoves(job(o)); return [m.main?.label ?? null, ...m.quiet.map((q) => q.label)]; };
const DONE = { doneAt: at(10) }, INVOICED = { ...DONE, invoicedAt: at(11), paymentDue: at(19) }, PAID = { ...INVOICED, paidAt: at(18), nextDue: null };

describe("where a job stands follows from its dates", () => {
  it.each<[Partial<WorkFacts>, string, string]>([
    [{}, "todo", "To do"], [{ visitAt: at(8) }, "booked", "Booked"], [DONE, "done", "Done"], [INVOICED, "invoiced", "Invoiced"], [PAID, "paid", "Paid"],
    [{ kind: "rental", startedAt: at(6) }, "booked", "Out with the customer"], [{ net: 0, ...DONE }, "done", "Done, free"],
    [{ invoicedAt: at(6) }, "todo", "To do, already invoiced"], [{ invoicedAt: at(6), paidAt: at(7) }, "todo", "To do, already paid"],
    [{ ...DONE, cancelledAt: at(11) }, "cancelled", "Cancelled"],
  ])("%o: %s, %s", (o, place, label) => expect([placeOf(job(o)), placeLabel(job(o))]).toEqual([place, label]));

  it("is over when it is done and paid, done and free, or cancelled; paid early is not over", () => {
    expect([PAID, { net: 0, ...DONE }, { cancelledAt: at(6) }].map((o) => isFinished(job(o)))).toEqual([true, true, true]);
    expect([{}, DONE, INVOICED, { paidAt: at(6), invoicedAt: at(6) }, { net: null, ...DONE }].map((o) => isFinished(job(o)))).toEqual([false, false, false, false, false]);
  });
});

describe("the day of the next step", () => {
  it("a booked time is that day; an invoice waits for its payment day; an open job never stays without a day", () => {
    expect(dueOf(job({ visitAt: at(8) }))).toEqual(at(8));
    expect(dueOf(job({ nextDue: new Date("2027-01-04T22:16:00Z") }))).toEqual(new Date("2027-01-04T00:00:00Z")); // planned for a day: no hour, so none is shown
    expect(dueOf(job(PAID))).toBeNull();
    expect(dueAfter(job(INVOICED), at(12))).toEqual(at(19));
    expect(dueAfter(job(DONE), at(12))).toEqual(at(12));
    expect(dueAfter(job({ nextDue: null }), at(12))).toEqual(at(12));
    expect(dueAfter(job(PAID), at(12))).toBeNull();
  });
});

describe("one main button", () => {
  it.each<[Partial<WorkFacts>, string | null]>([
    [{}, "Book a time"], [{ visitAt: at(8) }, "Done, get signature"], [DONE, "Invoice sent"], [INVOICED, "Paid"], [PAID, null],
    [{ kind: "demo", visitAt: at(8) }, "Demo held"], [{ kind: "rental" }, "Equipment handed over"], [{ kind: "rental", startedAt: at(6) }, "Equipment returned"],
    [{ kind: "purchase" }, "Machine delivered"], [{ kind: "demo", net: 0, ...DONE }, null], [{ cancelledAt: at(6) }, null],
  ])("%o: %s", (o, label) => expect(labels(o)[0]).toBe(label));

  it("has at most two more beside it, and never the same one twice", () => {
    for (const kind of WORK_KINDS) for (const o of [{}, { visitAt: at(8) }, { startedAt: at(6) }, DONE, INVOICED, PAID, { invoicedAt: at(6) }]) {
      const m = workMoves(job({ kind, ...o }));
      expect(m.quiet.length).toBeLessThanOrEqual(2);
      const keys = [...(m.main ? [m.main] : []), ...m.quiet, ...m.more].map((x) => x.key);
      expect(new Set(keys).size, `${kind} ${keys.join()}`).toBe(keys.length);
    }
  });
  it("a free job asks for no invoice, and one with an invoice out is not cancelled from here", () => {
    const keys = (o: Partial<WorkFacts>) => { const m = workMoves(job(o)); return [m.main, ...m.quiet, ...m.more].map((x) => x?.key); };
    expect(keys({ kind: "demo", net: 0 })).not.toContain("invoice");
    expect(keys({ kind: "demo", net: 30_000 })).toContain("invoice");
    expect(keys({})).toContain("cancel");
    expect(keys({ invoicedAt: at(6) })).not.toContain("cancel");
  });
  it("says the next step in words while it is open", () => {
    expect([{}, { visitAt: at(8) }, DONE, INVOICED, PAID].map((o) => stepOf(job(o)))).toEqual(["Book a time", "On site", "Send the invoice", "Check the payment", null]);
  });
});

describe("taking back the last step", () => {
  it("is the one marked last, also when the money came first", () => {
    expect([{}, DONE, INVOICED, PAID].map((o) => lastStep(job(o)))).toEqual([null, "done", "invoiced", "paid"]);
    expect(lastStep(job({ invoicedAt: at(6), paidAt: at(7), doneAt: at(9) }))).toBe("done");
    expect(lastStep(job({ doneAt: at(9), invoicedAt: at(9) }))).toBe("invoiced"); // marked in the same moment
  });
  it("not for the end of a demo: its sale went on from there", () => {
    expect(lastStep(job({ kind: "demo", ...DONE }))).toBeNull();
    expect(lastStep(job({ kind: "demo", ...INVOICED }))).toBe("invoiced");
    expect(lastStep(job({ kind: "demo", invoicedAt: at(6), doneAt: at(9) }))).toBeNull(); // invoiced before it was held
  });
});

it("the name of a job says what it is, once", () => {
  expect([whatIs("Hídpillér vizsgálat", "service"), whatIs("Survey of the bridge", "service"), whatIs("Demo", "demo")]).toEqual(["Hídpillér vizsgálat, Survey", "Survey of the bridge", "Demo"]);
});
