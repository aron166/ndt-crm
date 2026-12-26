import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ step: vi.fn(), toast: vi.fn(), dismiss: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: m.refresh, push: vi.fn() }) }));
vi.mock("@/app/actions/work", () => ({ workStepAction: m.step }));
vi.mock("@astryxdesign/core/Toast", () => ({ useToast: () => m.toast }));
import type { WorkFacts } from "@/lib/work/work";
import { useWork } from "./useWork";

const at = new Date("2026-12-20T09:00:00Z");
const facts: WorkFacts = { kind: "service", net: 100, nextDue: at, startedAt: null, doneAt: at, cancelledAt: null, invoicedAt: at, paymentDue: at, paidAt: null, visitAt: null };
const open = () => renderHook(() => useWork(7, facts));
const undo = () => (m.toast.mock.calls[0][0].endContent as React.ReactElement<{ label: string; onClick: () => void }>).props;

beforeEach(() => { vi.clearAllMocks(); m.step.mockResolvedValue({ success: true }); m.toast.mockReturnValue(m.dismiss); });

/** The answer to the question "Mark paid" asks. */
const pay = (x: ReturnType<typeof open>["result"]) => act(() => x.current.step({ do: "paid" }));

it("'Mark paid' asks first: a thumb on the wrong button records no money", () => {
  const { result } = open();
  act(() => result.current.go({ key: "paid" }));
  expect(result.current.asking).toBe("paid");
  expect(m.step).not.toHaveBeenCalled();
  act(() => result.current.back());
  expect(result.current.asking).toBeNull();
});

it("once it is saved the form is closed and the toast offers the way back, through the step that takes the last one back", async () => {
  const { result } = open();
  act(() => result.current.go({ key: "paid" }));
  pay(result);
  await waitFor(() => expect(m.toast).toHaveBeenCalledTimes(1));
  expect(m.step.mock.calls).toEqual([[7, { do: "paid" }]]);
  expect(result.current.asking).toBeNull();
  expect(undo().label).toBe("Undo");
  act(() => undo().onClick());
  await waitFor(() => expect(m.step).toHaveBeenLastCalledWith(7, { do: "undo" }));
  expect(m.dismiss).toHaveBeenCalled();
  expect(m.toast).toHaveBeenCalledTimes(1); // no toast about the undo
});

it("not saved, no toast: the page says why", async () => {
  m.step.mockResolvedValue({ error: "Mark the invoice as sent first" });
  const { result } = open();
  pay(result);
  await waitFor(() => expect(result.current.error).toBe("Mark the invoice as sent first"));
  expect(m.toast).not.toHaveBeenCalled();
});

it("no connection: the page says so and the question stays open with what was typed", async () => {
  m.step.mockRejectedValue(new TypeError("Failed to fetch"));
  const { result } = open();
  act(() => result.current.go({ key: "invoice" }));
  act(() => result.current.step({ do: "invoice", number: "E-1", due: "2027-01-10" }));
  await waitFor(() => expect(result.current.error).toBe("Could not save. Try again."));
  expect(result.current.asking).toBe("invoice");
});

it("the offer ends with the next step and with the page: it must never take back anything else", async () => {
  const { result, unmount } = open();
  pay(result);
  await waitFor(() => expect(m.toast).toHaveBeenCalled());
  act(() => result.current.go({ key: "done" }));
  expect(m.dismiss).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(result.current.pending).toBe(false));
  pay(result);
  await waitFor(() => expect(m.toast).toHaveBeenCalledTimes(2));
  unmount();
  expect(m.dismiss).toHaveBeenCalledTimes(2);
});
