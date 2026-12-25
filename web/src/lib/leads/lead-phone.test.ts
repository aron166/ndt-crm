import { describe, expect, it } from "vitest";
import { leadPhone, leadPhones } from "./lead-phone";

const known = { phone: "+36 30 111 1111", person: { phone: "06 30 111 1111" } };

describe("leadPhones", () => {
  it("dials the number sent with this lead first and keeps the older one second", () => {
    expect(leadPhones({ customFields: { contact_phone: "+36302222222" }, contact: known })).toEqual(["+36302222222", "+36 30 111 1111"]);
  });
  it("a number we corrected by hand goes before the one that was sent", () => {
    expect(leadPhone({ customFields: { contact_phone: "+36302222222", corrected_phone: "+36303333333" }, contact: known })).toBe("+36303333333");
  });
  it("skips empty, unusable and repeated values, and splits a field with several numbers", () => {
    expect(leadPhones({ customFields: { contact_phone: " " }, contact: { phone: "", person: { phone: "nincs" } } })).toEqual([]);
    expect(leadPhones({ customFields: { contact_phone: 12 }, contact: { phone: "+36301111111:::+3611234567", person: { phone: "06301111111" } } })).toEqual(["+36301111111", "+3611234567"]);
    expect(leadPhones({})).toEqual([]);
  });
});
