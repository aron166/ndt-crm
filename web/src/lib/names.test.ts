import { describe, expect, it } from "vitest";
import { fullName } from "./utils";
import { familyFirst, splitPersonName } from "./names";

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
  ])("family name first: %s", (typed, stored) => expect(splitPersonName(typed)).toEqual(stored));

  it("two given names: the family name stands first, as people here write it", () => {
    expect(splitPersonName("László Péter")).toEqual(name("László", "Péter"));
  });

  it.each([
    ["Márton Szabó", name("Szabó", "Márton")],
    ["Anna Mária Nagy", name("Nagy", "Anna Mária")],
    ["Dr. Márton Szabó", name("Dr. Szabó", "Márton")],
    ["John van Dyke", name("van Dyke", "John")],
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
