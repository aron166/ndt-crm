import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ createSavedView: vi.fn(async () => ({ success: true })), views: [] as object[], replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: m.push, refresh: vi.fn(), replace: m.replace }), usePathname: () => "/companies", useSearchParams: () => new URLSearchParams("step=late&tag=x") }));
vi.mock("@/lib/db", () => ({ db: { company: { findMany: vi.fn(async () => [{ id: 1, name: "Minta Kft." }]) } } }));
vi.mock("@/app/actions/saved-views", () => ({ getSavedViews: vi.fn(async () => m.views), createSavedView: m.createSavedView, deleteSavedView: vi.fn() }));
vi.mock("@/lib/companies/resolve", () => ({ resolveCompanyWhere: vi.fn(async () => ({})) }));
vi.mock("./load-steps", () => ({ companySteps: vi.fn(async () => new Map([[1, { title: "Call them", due: new Date("2026-01-12T09:00:00Z") }]])) }));
vi.mock("./last-contact", () => ({ lastContacts: vi.fn(async () => new Map()) }));
vi.mock("./facets", () => ({ loadFacets: vi.fn(async () => ({ industries: [], teaors: [], counties: [], statuses: [], accountTypes: [], warmths: [], pipelineStatuses: [] })) }));
vi.mock("@/components/CreateCompanyButton", () => ({ CreateCompanyButton: () => null }));
import CompaniesPage from "./page";

const page = async (q: Record<string, string>) => render(await CompaniesPage({ searchParams: Promise.resolve(q) }));

it("a saved view keeps the part of the band that is on, so it opens the list that was saved", async () => {
  await page({ step: "late", tag: "x" });
  fireEvent.click(screen.getByRole("button", { name: "Views" }));
  fireEvent.click(await screen.findByRole("button", { name: "Save this view" }));
  fireEvent.change(screen.getByLabelText("View name"), { target: { value: "Late, tag x" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(m.createSavedView).toHaveBeenCalledWith("company", "Late, tag x", { tag: "x", step: "late" }));
});

it("it is known again, and a view without the part is another one", async () => {
  m.views = [{ id: 1, name: "All of tag x", filters: { tag: "x" } }, { id: 2, name: "Late of tag x", filters: { tag: "x", step: "late" } }];
  await page({ step: "late", tag: "x" });
  expect(screen.getByRole("button", { name: "Late of tag x" })).toBeTruthy();
});
