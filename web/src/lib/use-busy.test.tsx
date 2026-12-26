import { act, render, renderHook, screen } from "@testing-library/react";
import { Component, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onFailure, useBusy } from "./use-busy";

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

describe("a save that fails", () => {
  class ErrorScreen extends Component<{ children: ReactNode }, { broken: boolean }> {
    state = { broken: false };
    static getDerivedStateFromError() { return { broken: true }; }
    render() { return this.state.broken ? <p>Something went wrong</p> : this.props.children; }
  }
  function Form({ error, onError }: { error: Error; onError?: (e: unknown) => void }) {
    const [busy, run] = useBusy(onError);
    return <><input aria-label="Name" defaultValue="" /><button disabled={busy} onClick={() => run(async () => { throw error; })}>Save</button></>;
  }
  const press = async (error: Error, onError?: (e: unknown) => void) => {
    render(<ErrorScreen><Form error={error} onError={onError} /></ErrorScreen>);
    (screen.queryByLabelText("Name") as HTMLInputElement).value = "Minta";
    await act(async () => screen.getByRole("button").click());
  };
  let log: ReturnType<typeof vi.spyOn>;
  beforeEach(() => { log = vi.spyOn(console, "error").mockImplementation(() => {}); });
  afterEach(() => log.mockRestore());

  it("leaves the page and what was typed, and the app is told", async () => {
    const heard = vi.fn(), stop = onFailure(heard);
    await press(new TypeError("Failed to fetch"));
    expect(screen.queryByText("Something went wrong")).toBeNull();
    expect(screen.getByLabelText("Name")).toHaveValue("Minta");
    expect(screen.getByRole("button")).toBeEnabled();
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
  });

  it("goes to the caller that asked for it, and to nobody else", async () => {
    const heard = vi.fn(), stop = onFailure(heard), own = vi.fn(), error = new Error("x");
    await press(error, own);
    expect(own).toHaveBeenCalledWith(error);
    expect(heard).not.toHaveBeenCalled();
    stop();
  });

  it("a redirect of a server action is no failure: the router still gets it", async () => {
    await press(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login;307;" }));
    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
  });
});
