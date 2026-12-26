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

it("Paid is one tap: once it is saved the toast offers the way back, through the step that takes the last one back", async () => {
  const { result } = open();
  act(() => result.current.go({ key: "paid" }));
  await waitFor(() => expect(m.toast).toHaveBeenCalledTimes(1));
  expect(m.step.mock.calls).toEqual([[7, { do: "paid" }]]);
  expect(undo().label).toBe("Undo");
  act(() => undo().onClick());
  await waitFor(() => expect(m.step).toHaveBeenLastCalledWith(7, { do: "undo" }));
  expect(m.dismiss).toHaveBeenCalled();
  expect(m.toast).toHaveBeenCalledTimes(1); // no toast about the undo
});

it("not saved, no toast: the page says why", async () => {
  m.step.mockResolvedValue({ error: "Mark the invoice as sent first" });
  const { result } = open();
  act(() => result.current.go({ key: "paid" }));
  await waitFor(() => expect(result.current.error).toBe("Mark the invoice as sent first"));
  expect(m.toast).not.toHaveBeenCalled();
});

it("the offer ends with the next step and with the page: it must never take back anything else", async () => {
  const { result, unmount } = open();
  act(() => result.current.go({ key: "paid" }));
  await waitFor(() => expect(m.toast).toHaveBeenCalled());
  act(() => result.current.go({ key: "done" }));
  expect(m.dismiss).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(result.current.pending).toBe(false));
  act(() => result.current.go({ key: "paid" }));
  await waitFor(() => expect(m.toast).toHaveBeenCalledTimes(2));
  unmount();
  expect(m.dismiss).toHaveBeenCalledTimes(2);
});
