import { describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ lead: { findFirst: vi.fn() }, opportunityPerson: { findMany: vi.fn() }, contact: { findMany: vi.fn() } }));
vi.mock("@/lib/db", () => ({ db }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
import { colleagues, peopleOn } from "./people";

const person = (id: number, firstName: string, lastName: string, email: string | null = null) => ({ id, firstName, lastName, email, phone: null, contacts: [] });

describe("the people on an opportunity", () => {
  it("are written with the family name first; nobody's stored dash is shown", async () => {
    db.lead.findFirst.mockResolvedValue({ companyId: 4 });
    db.opportunityPerson.findMany.mockResolvedValue([person(1, "Márton", "Szabó"), person(2, "Anna", "-"), person(3, "-", "-", "a@b.test"), person(4, "-", "-")].map((p, i) => ({ roles: ["asked"], isMain: i === 0, person: p })));
    expect((await peopleOn(1, 9)).map((p) => p.name)).toEqual(["Szabó Márton", "Anna", "a@b.test", "No name"]);
  });
  it("so are the ones offered beside them", async () => {
    db.contact.findMany.mockResolvedValue([{ role: "Engineer", person: person(1, "Márton", "Szabó") }]);
    expect(await colleagues(1, 4, 9)).toEqual([{ id: 1, name: "Szabó Márton", title: "Engineer" }]);
  });
});
