import { describe, expect, it } from "vitest";
import { customerName } from "./customer";

describe("what an opportunity is called", () => {
  const person = { firstName: "Anna", lastName: "Minta" };
  it("the company, then the person, then the name they typed, then the subject", () => {
    expect(customerName({ company: { name: "Minta Kft." }, contact: { person } })).toBe("Minta Kft.");
    expect(customerName({ company: null, contact: { person }, subject: "x" })).toBe("Minta Anna");
    expect(customerName({ contact: { person: { firstName: null, lastName: null } }, customFields: { contact_name: "Kis Béla" } })).toBe("Kis Béla");
    expect(customerName({ customFields: null, subject: "Bridge" })).toBe("Bridge");
    expect(customerName({})).toBe("Unnamed");
  });
});
