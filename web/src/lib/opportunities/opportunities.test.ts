import { describe, expect, it } from "vitest";
import { withMain } from "./main-contact";
import { canBeMain, cleanRoles } from "./roles";
import { openOpportunitySchema } from "./open";
import { titleOf, topicOf } from "./title";

describe("people on an opportunity", () => {
  it("keeps known roles once, in one order", () => expect(cleanRoles(["on_site", "x", "decides", "decides", 3])).toEqual(["decides", "on_site"]));
  it("the main contact decides or asked: paying or being on site is not enough", () => {
    expect([canBeMain(["asked"]), canBeMain(["pays", "decides"]), canBeMain(["pays", "on_site"]), canBeMain([])]).toEqual([true, true, false, false]);
  });
  it("a private person stands in for the contact the older screens read; a company contact is left alone", () => {
    const person = { id: 4, firstName: "Kata", lastName: "Teszt", email: "k@x.test", phone: "1" };
    expect(withMain({ contact: null, people: [{ person }] })!.contact).toMatchObject({ personId: 4, person: { id: 4 } });
    const contact = { personId: 9 };
    expect(withMain({ contact, people: [{ person }] })!.contact).toBe(contact);
    expect(withMain({ contact: null, people: [] })!.contact).toBeNull();
    expect(withMain(null)).toBeNull();
  });
});

describe("what a new one needs", () => {
  const ok = { title: "Slab survey", companyId: 1, nextAction: "Call", nextDue: "2030-01-02T10:00:00Z" };
  const says = (o: object) => openOpportunitySchema.safeParse({ ...ok, ...o }).error?.issues[0]?.message;
  it("a person or a company, a subject, and a next step with a date", () => {
    expect(says({})).toBeUndefined();
    expect(says({ companyId: null, personId: 5 })).toBeUndefined();
    expect(says({ companyId: null })).toBe("An opportunity needs a person or a company");
    expect(says({ title: " " })).toBe("Say what it is about");
    expect(says({ nextAction: "" })).toBe("Say what the next step is");
    expect(says({ nextDue: "x" })).toBe("Give the next step a date");
  });
});

it("a form's own code is not a title", () => {
  expect(titleOf({ subject: "service_concrete", serviceInterest: "Slab survey" })).toBe("Slab survey");
  expect(titleOf({ subject: " ", serviceInterest: null })).toBeNull();
});

it("in a list an opportunity goes without the words every enquiry starts with, and no other word is lost", () => {
  expect([topicOf("Minta érdeklődés: Híd pályalemez"), topicOf("Web enquiry: Bridge"), topicOf("Slab: thickness"), topicOf("Érdeklődés:"), topicOf(" "), topicOf(null)])
    .toEqual(["Híd pályalemez", "Bridge", "Slab: thickness", "Érdeklődés:", null, null]);
});
