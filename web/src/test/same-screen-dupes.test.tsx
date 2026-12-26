import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const window_ = vi.hoisted(() => (name: string) => {
  const Window = ({ open }: { open: boolean }) => (open ? <p role="dialog">{name}</p> : null);
  return Window;
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/components/LogInteractionModal", () => ({ LogInteractionModal: window_("log a call") }));
vi.mock("@/components/SendEmailModal", () => ({ SendEmailModal: window_("mail") }));
vi.mock("@/app/(app)/tasks/TaskModal", () => ({ TaskModal: window_("task") }));
vi.mock("@/components/LeaveCompanyModal", () => ({ LeaveCompanyModal: window_("left") }));
vi.mock("@/app/(app)/persons/[id]/SetEmployerModal", () => ({ SetEmployerModal: window_("employer") }));
vi.mock("@/app/(app)/companies/[id]/AddContactModal", () => ({ AddContactModal: window_("add a person") }));

import { CompanyDetailClient } from "@/app/(app)/companies/[id]/CompanyDetailClient";
import { PersonDetailClient } from "@/app/(app)/persons/[id]/PersonDetailClient";

const SRC = path.resolve(__dirname, "..");
/** The page and everything of ours it is built from: a second control is one wherever it is written. */
function filesOf(entry: string, seen = new Set<string>()): string[] {
  const file = path.join(SRC, entry);
  if (seen.has(file)) return [];
  seen.add(file);
  for (const [, from] of readFileSync(file, "utf8").matchAll(/from "((?:\.|@\/(?:components|app\/\(app\)))[^"]*)"/g)) {
    const base = from.startsWith("@/") ? path.join(SRC, from.slice(2)) : path.resolve(path.dirname(file), from);
    const found = [`${base}.tsx`, `${base}.ts`].find(existsSync);
    if (found) filesOf(path.relative(SRC, found), seen);
  }
  return [...seen];
}
const count = (files: string[], needle: string) => files.reduce((n, f) => n + readFileSync(f, "utf8").split(needle).length - 1, 0);

/** Every button that can be seen is tapped once: how many of them open which window. */
function windows(page: React.ReactElement, where: "page" | "phone bar") {
  const tally: Record<string, number> = {};
  for (let i = 0; ; i++) {
    cleanup();
    render(page);
    const bar = screen.getByRole("group", { name: "Actions" });
    const button = (where === "page" ? screen.getAllByRole("button").filter((b) => !bar.contains(b)) : within(bar).getAllByRole("button"))[i];
    if (!button) return tally;
    fireEvent.click(button);
    for (const w of screen.queryAllByRole("dialog")) tally[w.textContent!] = (tally[w.textContent!] ?? 0) + 1;
  }
}

const none = { interactions: [], tasks: [], initialTags: [], auditEntries: [], open: { count: 0, value: 0 }, money: null };
const people = { firstName: "Anna", lastName: "Minta", phone: "+36300000001", email: "anna@example.test" };
const PERSON = (
  <PersonDetailClient {...none} conversations={[]} person={{ id: 1, ...people, linkedinUrl: null, notes: null }}
    contacts={[{ id: 2, companyId: 3, role: null, startedAt: null, endedAt: null, company: { id: 3, name: "Minta Kft.", city: null } }]} />
);
const COMPANY = (
  <CompanyDetailClient {...none} appEvents={[]} attributes={[]} company={{ id: 3, name: "Minta Kft.", createdAt: "2026-12-01T08:00:00Z", ndtMethods: [], productAreas: [], materials: [], products: [] } as never}
    contacts={[{ id: 2, personId: 1, role: null, email: null, phone: null, endedAt: null, person: people }]} />
);

const actions = () => within(screen.getByRole("group", { name: "Actions" }));
const page = (el: React.ReactElement<object>, more: object) => render(<el.type {...el.props} {...more} />);

describe("the page of a customer", () => {
  afterEach(cleanup);
  it("the number stands on the Call button and nowhere else, the address only where it can be tapped", () => {
    for (const el of [PERSON, COMPANY]) {
      cleanup();
      page(el, {});
      expect(screen.getAllByText("+36300000001")).toHaveLength(2); // the button of the band, and the bar that takes its place on a phone
      expect(screen.getAllByText("anna@example.test")).toHaveLength(1);
    }
  });
  it("without an address there is no Email that opens an empty letter, but a way to add one", () => {
    page(PERSON, { person: { ...PERSON.props.person, email: null } });
    expect(screen.queryByRole("button", { name: "Email" })).toBeNull();
    expect(actions().queryByRole("button", { name: "Write an email" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add email" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Email"));
    cleanup();
    page(COMPANY, { contacts: [{ ...COMPANY.props.contacts[0], person: { ...people, email: null } }] });
    expect(screen.queryByRole("button", { name: "Email" })).toBeNull();
    expect(screen.getByRole("link", { name: "Add email" }).getAttribute("href")).toBe("/persons/1?edit=email");
  });
  it("sent from there, the person opens on the empty address", () => {
    page(PERSON, { person: { ...PERSON.props.person, email: null }, startAt: "email" });
    expect(document.activeElement).toBe(screen.getByLabelText("Email"));
  });
  it("somebody without a company: nothing is said about where they do not work", () => {
    page(PERSON, { contacts: [] });
    expect(screen.queryByText(/do not know|Private person/)).toBeNull();
  });
  it("the history of a company leads to the person who was spoken to", () => {
    page(COMPANY, { interactions: [{ id: 4, type: "call", direction: "outbound", notes: null, outcome: null, occurredAt: "2026-12-20T09:00:00Z", person: { id: 8, firstName: "Béla", lastName: "Teszt" } }] });
    expect(screen.getByRole("link", { name: "Teszt Béla" }).getAttribute("href")).toBe("/persons/8");
  });
});

// Two controls on one screen making the identical call: only the one in the band stays. On a phone the bar under the thumb stands in its place.
describe("no duplicate controls on one screen", () => {
  afterEach(cleanup);
  it("person page has a single button to log a call and one to change the employer", () => {
    const files = filesOf("app/(app)/persons/[id]/PersonDetailClient.tsx");
    expect(files.length).toBeGreaterThan(10);
    expect(count(files, 'setModal("log")')).toBe(1);
    expect(count(files, 'setModal("move")')).toBe(1);
    expect(windows(PERSON, "page")).toEqual({ "log a call": 1, mail: 1, employer: 1, left: 1, task: 1 });
    expect(windows(PERSON, "phone bar")).toEqual({ "log a call": 1, mail: 1 });
  });
  it("company page opens the add-contact modal from a single button", () => {
    const files = filesOf("app/(app)/companies/[id]/CompanyDetailClient.tsx");
    expect(files.length).toBeGreaterThan(10);
    expect(count(files, 'setModal("person")')).toBe(1);
    expect(windows(COMPANY, "page")).toEqual({ "add a person": 1, "log a call": 1, mail: 1, task: 1 });
    expect(windows(COMPANY, "phone bar")).toEqual({ "log a call": 1, mail: 1 });
  });
  it("the bar and the buttons of the band are never there together", () => {
    const css = (f: string) => readFileSync(path.join(SRC, "components/customer", f), "utf8");
    expect(css("who.module.css")).toMatch(/@media \(max-width: 639px\) \{ \.reach \{ display: none; \} \}/);
    expect(css("phone-bar.module.css")).toMatch(/^\.bar, \.space \{ display: none; \}\n@media \(max-width: 639px\)/);
  });
});
