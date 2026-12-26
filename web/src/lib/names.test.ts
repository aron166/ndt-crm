import { describe, expect, it } from "vitest";
import { splitPersonName } from "./names";
import { familyFirst, fullName } from "./utils";

const name = (lastName: string, firstName: string) => ({ firstName, lastName });

describe("splitPersonName", () => {
  it.each([
    ["Szabó Márton", name("Szabó", "Márton")],
    ["szabó márton", name("szabó", "márton")],
    ["Szabo Marton", name("Szabo", "Marton")],
    ["Nagy Anna Mária", name("Nagy", "Anna Mária")],
    ["Kiss Szabó Anna", name("Kiss Szabó", "Anna")],
    ["Kovács Jánosné", name("Kovács", "Jánosné")],
    ["Dr. Szabó Márton", name("Dr. Szabó", "Márton")],
    ["Kiss Anna-Mária", name("Kiss", "Anna-Mária")],
    ["Kovács Anett", name("Kovács", "Anett")],
    ["Simon Anna Mária", name("Simon", "Anna Mária")],
    ["Balázs Péter", name("Balázs", "Péter")],
    ["Nagy Simon", name("Nagy", "Simon")],
    ["Szabó Márton Zétény", name("Szabó", "Márton Zétény")],
    ["Szabó Márton dr.", name("dr. Szabó", "Márton")],
    ["Kovács Péter ügyvezető", name("Kovács", "Péter ügyvezető")],
    ["Szabó Márton (Minta Kft.)", name("Szabó", "Márton (Minta Kft.)")],
  ])("family name first: %s", (typed, stored) => expect(splitPersonName(typed)).toEqual(stored));

  it("two given names: the family name stands first, as people here write it", () => {
    expect(splitPersonName("László Péter")).toEqual(name("László", "Péter"));
  });

  it.each([
    ["Márton Szabó", name("Szabó", "Márton")],
    ["Anna Mária Nagy", name("Nagy", "Anna Mária")],
    ["Dr. Márton Szabó", name("Dr. Szabó", "Márton")],
    ["John van Dyke", name("van Dyke", "John")],
    ["John Martin", name("Martin", "John")],
    ["Anna Simon", name("Simon", "Anna")],
    ["Nóra Barna", name("Barna", "Nóra")],
    ["Katalin Rózsa", name("Rózsa", "Katalin")],
    ["Zoltán Virág", name("Virág", "Zoltán")],
    ["Anna Mária Simon", name("Simon", "Anna Mária")],
  ])("given name first: %s", (typed, stored) => expect(splitPersonName(typed)).toEqual(stored));

  it("one word, only spaces, nothing", () => {
    expect(splitPersonName(" Márton ")).toEqual(name("-", "Márton"));
    expect(splitPersonName("Dr. Szabó")).toEqual(name("-", "Dr. Szabó"));
    expect(splitPersonName("  ")).toBeNull();
    expect(splitPersonName(undefined)).toBeNull();
  });
});

describe("a person who gave one name", () => {
  it("never gets the stored dash on paper or on screen", () => {
    expect(familyFirst({ lastName: "-", firstName: "Márton" })).toBe("Márton");
    expect(familyFirst({ lastName: "Szabó", firstName: "Márton" })).toBe("Szabó Márton");
    expect(familyFirst({ lastName: null, firstName: "-" })).toBeNull();
    expect(familyFirst(null)).toBeNull();
    expect(fullName("Márton", "-")).toBe("Márton");
    expect(fullName("-", "-")).toBe("-");
  });
});
