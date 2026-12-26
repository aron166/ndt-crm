import { render, screen, fireEvent } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import AppError from "./error";

vi.mock("@/components/frame/SearchButton", () => ({ SearchButton: () => null }));

it("a page that broke says so and can be tried again", () => {
  const reset = vi.fn();
  render(<AppError error={Object.assign(new Error("x"), { digest: "abc1" })} reset={reset} />);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Something went wrong");
  expect(screen.getByText("abc1")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(reset).toHaveBeenCalledOnce();
});
