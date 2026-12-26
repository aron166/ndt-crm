import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// A save that never arrives, and one that is refused: the form says so beside it, and what was typed stays.
const save = vi.hoisted(() => vi.fn(async (): Promise<unknown> => { throw new TypeError("Failed to fetch"); }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/components/access/Access", () => ({ useCan: () => true, SettingsFields: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/app/actions/interactions", () => ({ logInteraction: save }));
vi.mock("@/app/actions/persons", () => ({ createPerson: save }));
vi.mock("@/app/actions/companies", () => ({ createCompany: save }));
vi.mock("@/app/actions/email", () => ({ sendCrmEmail: save }));
vi.mock("@/app/actions/calls", () => ({ correctCallOutcome: save }));
vi.mock("@/app/actions/tasks", () => ({ createTask: save, updateTask: save }));
vi.mock("@/app/actions/saved-views", () => ({ createSavedView: save, deleteSavedView: save }));
vi.mock("@/app/actions/leads", async (orig) => Object.fromEntries(Object.keys(await orig<object>()).map((k) => [k, save])));

import { CallOutcomeModal } from "@/app/(app)/leads/CallOutcomeModal";
import { LeadStatusSetupClient } from "@/app/(app)/leads/setup/LeadStatusSetupClient";
import { QualificationQuestionsClient } from "@/app/(app)/leads/setup/QualificationQuestionsClient";
import { ScriptVariantsClient } from "@/app/(app)/leads/setup/ScriptVariantsClient";
import { TaskModal } from "@/app/(app)/tasks/TaskModal";
import { CreateCompanyModal } from "@/components/CreateCompanyModal";
import { CreatePersonModal } from "@/components/CreatePersonModal";
import { LeadMoveDialog } from "@/components/LeadMoveDialog";
import { LogInteractionModal } from "@/components/LogInteractionModal";
import { SavedViewsDropdown } from "@/components/SavedViewsDropdown";
import { SendEmailModal } from "@/components/SendEmailModal";

const field = (label: RegExp) => screen.getByLabelText<HTMLInputElement>(label, { selector: "input, textarea" });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const close = vi.fn();
const stage = { id: 1, key: "new", label: "New", color: "#123456", position: 0, isInitial: false, isTerminal: false, isCommitment: false, description: null };

beforeEach(() => { vi.clearAllMocks(); vi.spyOn(console, "error").mockImplementation(() => {}); });

/** What is on the screen, the button that opens the form in it, what is typed, and the button that saves. */
const FORMS: [string, React.ReactElement, { open?: string; type: [RegExp, string][]; send: string }][] = [
  ["an interaction", <LogInteractionModal key="1" open onClose={close} companyId={3} />, { type: [[/^Note/, "They call back in May"]], send: "Log" }],
  ["a person", <CreatePersonModal key="1" open onClose={close} />, { type: [[/^Last name/, "Minta"], [/^First name/, "Anna"]], send: "Create person" }],
  ["a company", <CreateCompanyModal key="1" open onClose={close} />, { type: [[/^Company name/, "Minta Kft."]], send: "Create company" }],
  ["an email", <SendEmailModal key="1" open onClose={close} defaultTo="anna@example.com" />, { type: [[/^Subject/, "Slab"], [/^Message/, "Dear Anna"]], send: "Send" }],
  ["a move", <LeadMoveDialog key="1" leadId={1} from="new" target="qualified" targetLabel="Qualified" onClose={close} onMoved={close} />, { type: [[/^Next step/, "Write the offer"]], send: "Move" }],
  ["a call", <CallOutcomeModal key="1" open onClose={close} leadId={1} />, { type: [[/^Note/, "Nobody there"]], send: "Log call" }],
  ["a task", <TaskModal key="1" open onClose={close} />, { type: [[/^Title/, "Ask again"]], send: "Create" }],
  ["the call scripts", <ScriptVariantsClient key="1" variants={[]} stats={[]} />, { type: [[/^Call scripts/, "a|Short"]], send: "Save scripts" }],
  ["the setter questions", <QualificationQuestionsClient key="1" questions={[]} sets={[]} introUrl={null} />, { type: [[/^Product leaflet link/, "https://example.com"]], send: "Save questions" }],
  ["a stage", <LeadStatusSetupClient key="1" statuses={[]} />, { type: [], send: "Create default stages" }],
  ["a new stage", <LeadStatusSetupClient key="1" statuses={[stage]} />, { open: "Add stage", type: [[/^Stage name/, "Being discussed"]], send: "Add" }],
  ["a changed stage", <LeadStatusSetupClient key="1" statuses={[stage]} />, { open: "summary", type: [[/^Stage name/, "Fresh"]], send: "Save" }],
  ["a view", <SavedViewsDropdown key="1" entityType="company" basePath="/companies" currentParams={{ q: "x" }} views={[]} />, { open: "Views", type: [], send: "Save this view" }],
];

describe.each([
  ["does not arrive", async () => { throw new TypeError("Failed to fetch"); }, "Could not save. Try again."],
  ["is refused", async () => ({ error: "Not allowed" }), "Not allowed"],
])("a save that %s", (_, answer, words) => {
  it.each(FORMS)("%s", async (name, view, { open, type, send }) => {
    save.mockImplementation(answer);
    render(view);
    if (open === "summary") fireEvent.click(screen.getByText("New")); else if (open) press(open);
    for (const [label, value] of type) fireEvent.change(field(label), { target: { value } });
    press(send);
    if (name === "a view") { fireEvent.change(field(/^View name/), { target: { value: "Mine" } }); press("Save"); }
    expect((await screen.findByRole("alert")).textContent).toBe(words);
    expect(save).toHaveBeenCalledTimes(1);
    for (const [label, value] of type) expect(field(label).value).toBe(value);
    if (name === "a view") expect(field(/^View name/).value).toBe("Mine");
    expect(close).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText(/^(Saving|Sending)/)).toBeNull());
  });
});
