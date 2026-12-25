import { describe, expect, it } from "vitest";
import { leadPhone, leadPhones } from "./lead-phone";

const known = { phone: "+36 30 111 1111", person: { phone: "06 30 111 1111" } };

describe("leadPhones", () => {
  it("dials the number sent with this lead first and keeps the older one second", () => {
    expect(leadPhones({ sourceApp: null, customFields: { contact_phone: "+36302222222" }, contact: known })).toEqual(["+36302222222", "+36 30 111 1111"]);
  });
  it("a number we corrected by hand goes before the one that was sent", () => {
    expect(leadPhone({ sourceApp: null, customFields: { contact_phone: "+36302222222", corrected_phone: "+36303333333" }, contact: known })).toBe("+36303333333");
  });
  it("skips empty, unusable and repeated values, and splits a field with several numbers", () => {
    expect(leadPhones({ sourceApp: null, customFields: { contact_phone: " " }, contact: { phone: "", person: { phone: "nincs" } } })).toEqual([]);
    expect(leadPhones({ sourceApp: null, customFields: { contact_phone: 12 }, contact: { phone: "+36301111111:::+3611234567", person: { phone: "06301111111" } } })).toEqual(["+36301111111", "+3611234567"]);
    expect(leadPhones({ sourceApp: null })).toEqual([]);
  });
  it("a number Explee looked up is dialled only when we had none", () => {
    const customFields = { contact_phone: "+36302222222" };
    expect(leadPhones({ sourceApp: "explee", customFields, contact: known })).toEqual(["+36 30 111 1111", "+36302222222"]);
    expect(leadPhones({ sourceApp: "explee", customFields, contact: { phone: null, person: null } })).toEqual(["+36302222222"]);
    expect(leadPhone({ sourceApp: "explee", customFields: { ...customFields, corrected_phone: "+36303333333" }, contact: known })).toBe("+36303333333");
  });
});
