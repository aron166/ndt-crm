import { describe, expect, it } from "vitest";
import { cleanValue, fieldKey, missingFor, ownFieldsFrom, ownValues, showValue, withField, type OwnField } from "./own-fields";

const f = (o: Partial<OwnField> = {}): OwnField => ({ key: "site", label: "Site", type: "text", options: [], beforeOffer: false, ...o });

describe("own fields", () => {
  it("reads what is saved and leaves out a broken one", () => {
    expect(ownFieldsFrom(null)).toEqual({ opportunity: [], company: [] });
    expect(ownFieldsFrom({ ownFields: { opportunity: [f(), { label: "no key" }, "x"], company: "x" } })).toEqual({ opportunity: [f()], company: [] });
  });

  it("the same name gives the same key, so a field added again finds its values", () => {
    expect(fieldKey("Mérés helye (m²)")).toBe("meres_helye_m");
    expect(fieldKey("???")).toBe("field");
  });

  it("adds and changes, but never the kind of a field or two of the same name", () => {
    const one = withField([], { label: " Site ", type: "text" });
    expect(one).toEqual({ fields: [f()] });
    expect(withField([f()], { label: "site", type: "date" })).toEqual({ error: "There is a field with this name already" });
    expect(withField([f()], { key: "site", label: "Where", type: "number", beforeOffer: true })).toEqual({ fields: [f({ label: "Where", beforeOffer: true })] });
    expect(withField([f()], { key: "gone", label: "Where", type: "text" })).toHaveProperty("error");
    expect(withField([], { label: "Access", type: "choice", options: ["Lift"] })).toEqual({ error: "Give at least two choices" });
    expect(withField([], { label: "Access", type: "choice", options: ["Lift", " Lift", "Ladder", ""] })).toMatchObject({ fields: [{ options: ["Lift", "Ladder"] }] });
    // "Site" was renamed to "Where", so its name is free again; what is written in the old one stays there.
    expect(withField([f({ label: "Where" })], { label: "Site", type: "date" })).toEqual({ fields: [f({ label: "Where" }), f({ key: "site_2", type: "date" })] });
    expect(withField([], { label: "", type: "text" })).toEqual({ error: "Give the field a name" });
  });

  it("cleans a value by its kind", () => {
    expect(cleanValue(f({ type: "number" }), " 1 200,5 ")).toEqual({ value: "1200.5" });
    expect(cleanValue(f({ type: "number" }), "a lot")).toEqual({ error: "Site: write a number" });
    expect(cleanValue(f({ type: "date" }), "2026-02-30")).toHaveProperty("error");
    expect(cleanValue(f({ type: "date" }), "2026-02-28")).toEqual({ value: "2026-02-28" });
    expect(cleanValue(f({ type: "choice", options: ["A", "B"] }), "C")).toHaveProperty("error");
    expect(cleanValue(f({ type: "yes_no" }), "maybe")).toHaveProperty("error");
    expect(cleanValue(f({ type: "yes_no" }), "")).toEqual({ value: "" });
  });

  it("shows it and says what an offer waits for", () => {
    expect(showValue(f({ type: "number" }), "1200.5")).toBe("1,200.5");
    expect(showValue(f({ type: "date" }), "2026-02-28")).toBe("28 Feb 2026");
    const values = ownValues({ utm_source: "x", own: { site: "Győr", empty: "", odd: 4 } });
    expect(values).toEqual({ site: "Győr" });
    // The field came back as another kind: what was written in it is shown as it is, and does not count as filled in.
    expect(showValue(f({ type: "date" }), "Győr")).toBe("Győr");
    expect(showValue(f({ type: "number" }), "Győr")).toBe("Győr");
    expect(showValue(f({ type: "yes_no" }), "Győr")).toBe("Győr");
    expect(missingFor([f({ type: "date", beforeOffer: true })], values)).toEqual(["Site"]);
    expect(missingFor([f({ beforeOffer: true }), f({ key: "b", label: "Budget", beforeOffer: true }), f({ key: "c", label: "C" })], values)).toEqual(["Budget"]);
  });
});
