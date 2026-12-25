import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { useBusy } from "./use-busy";

it("is busy until the last save is done", async () => {
  const { result } = renderHook(() => useBusy());
  const ends: (() => void)[] = [];
  const save = () => new Promise<void>((r) => { ends.push(r); });
  act(() => { result.current[1](save); result.current[1](save); });
  expect(result.current[0]).toBe(true);
  await act(async () => ends[0]());
  expect(result.current[0]).toBe(true);
  await act(async () => ends[1]());
  expect(result.current[0]).toBe(false);
});
