// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { addTag } from "@/app/actions/tags";
import { TagInput } from "@/components/tags/TagInput";

vi.mock("@/app/actions/tags", () => ({ addTag: vi.fn(async () => ({ error: "Too long." })), removeTag: vi.fn() }));

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal("fetch", vi.fn(async () => ({ json: async () => [] }))); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("a list still on its way does not open over what a failed save says", async () => {
  render(<TagInput taggableType="company" taggableId={1} initialTags={[]} />);
  const field = screen.getByLabelText("Add a tag") as HTMLInputElement;
  fireEvent.change(field, { target: { value: "proba" } });
  fireEvent.keyDown(field, { key: "Enter" });
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(addTag).toHaveBeenCalledOnce();
  expect(screen.getByRole("alert").textContent).toBe("Too long.");
  expect(field.value).toBe("proba");
  expect(screen.queryByText("or press Enter to create")).toBeNull();
});
