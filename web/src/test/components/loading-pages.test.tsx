import { readdirSync } from "node:fs";
import { join } from "node:path";
import type { ComponentType } from "react";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const at = vi.hoisted(() => ({ path: "/" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => at.path, useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/db", () => ({ db: {} }));

const APP = join(__dirname, "../../app/(app)");
const pages = readdirSync(APP, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith("loading.tsx")).sort();

// The page that arrives brings its own button: a window opened from the one of the loading page would go with it, and what was typed.
it.each(pages)("%s: no button of the page works before the page is there", async (file) => {
  at.path = `/${file.split("/").slice(0, -1).filter((p) => !p.startsWith("(")).map((p) => p.replace(/^\[.*\]$/, "12")).join("/")}`;
  const { default: Loading } = (await import(/* @vite-ignore */ join(APP, file))) as { default: ComponentType };
  render(<Loading />);
  const on = screen.queryAllByRole<HTMLButtonElement>("button").filter((b) => !b.disabled && !b.hasAttribute("data-search"));
  expect(on.map((b) => b.textContent || b.getAttribute("aria-label"))).toEqual([]);
});

it.each([["leads", "New opportunity"], ["tasks", "New task"], ["companies", "New company"], ["persons", "New person"], ["(dashboard)", "Task"]])("%s shows the button already, off", async (page, name) => {
  at.path = page.startsWith("(") ? "/" : `/${page}`;
  const { default: Loading } = (await import(/* @vite-ignore */ join(APP, page, "loading.tsx"))) as { default: ComponentType };
  render(<Loading />);
  expect(screen.getByRole<HTMLButtonElement>("button", { name }).disabled).toBe(true);
});
