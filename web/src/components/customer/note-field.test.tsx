import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/app/actions/interactions", () => ({ logInteraction: m.save }));
vi.mock("@/app/actions/work", () => ({ workStepAction: m.save }));
vi.mock("@astryxdesign/core/Toast", () => ({ useToast: () => vi.fn() }));
import { useWork } from "@/app/(app)/work/[id]/useWork";
import type { WorkFacts } from "@/lib/work/work";
import { useCustomer } from "./useCustomer";

let answer!: (r: object) => void;
beforeEach(() => { m.save.mockReset().mockReturnValue(new Promise((r) => { answer = r; })); });

const useCustomerNote = () => { const x = useCustomer({ companyId: 3 }); return { note: x.note, setNote: x.setNote, add: x.addNote }; };
const useJobNote = () => { const x = useWork(7, {} as WorkFacts); return { note: x.note, setNote: x.setNote, add: () => x.step({ do: "note", note: x.note }) }; };

describe.each([["a company or a person", useCustomerNote], ["a job", useJobNote]])("the note field of %s", (_, hook) => {
  const send = async (after?: string) => {
    const { result } = renderHook(hook);
    act(() => result.current.setNote("Called, no answer "));
    act(() => result.current.add());
    if (after) act(() => result.current.setNote(after));
    await act(async () => answer({ success: true }));
    return result.current.note;
  };
  it("is empty once the note is saved", async () => expect(await send()).toBe(""));
  it("keeps what was typed while it was being saved", async () => expect(await send("Called, no answer. Again on Monday")).toBe("Called, no answer. Again on Monday"));
});
