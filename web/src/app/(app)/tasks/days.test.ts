import { describe, expect, it } from "vitest";
import { bucketOf, buckets, dateValue, dotDays, isIn, readDue, whenDue, withoutName } from "./days";

const now = new Date("2026-12-26T10:00:00Z"); // Saturday
const d = (s: string | null) => ({ type: "call", dueDate: s ? new Date(s) : null });
const agreed = (s: string) => ({ ...d(s), setMembership: ["callback"] });

describe("the day of a task", () => {
  it("is the day in Budapest, and late only from the day after", () => {
    expect(bucketOf(d("2026-12-26T07:00:00Z"), now)).toBe("today"); // its hour has passed
    expect(bucketOf(d("2026-12-25T23:30:00Z"), now)).toBe("today"); // after midnight here
    expect(bucketOf(d("2026-12-25"), now)).toBe("late");
    expect(bucketOf(d(null), now)).toBe("none");
  });

  it("but an hour the customer agreed is late once it has passed", () => {
    expect(bucketOf(agreed("2026-12-26T07:00:00Z"), now)).toBe("late");
    expect(bucketOf(agreed("2026-12-26T10:30:00Z"), now)).toBe("today");
    expect(whenDue(agreed("2026-12-26T07:00:00Z"), now)).toEqual({ text: "08:00, late", late: true });
    expect(whenDue(agreed("2026-12-26T10:30:00Z"), now)).toEqual({ text: "today 11:30", late: false });
  });

  it("six days have their own name, then it is later", () => {
    expect(bucketOf(d("2027-01-01"), now)).toBe("2027-01-01");
    expect(bucketOf(d("2027-01-02"), now)).toBe("later");
    expect(buckets(now).map((b) => b.short)).toEqual(["Late", "Today", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Later", "No date"]);
    expect(buckets(now)[2].long).toBe("Tomorrow, Sunday 27");
  });

  it("the dots add up to the list, and every dot filters to exactly what it counts", () => {
    const dues = [d(null), agreed("2026-12-26T07:00:00Z"), d("2026-12-20"), d("2026-12-26"), d("2026-12-28"), d("2026-12-28T09:00:00Z"), d("2027-03-01")];
    const dots = dotDays(dues, now, (k) => k);
    expect(dots.reduce((n, x) => n + x.count, 0)).toBe(dues.length);
    for (const dot of dots) expect(dues.filter((x) => isIn(bucketOf(x, now), readDue(dot.key, now)))).toHaveLength(dot.count);
    expect(dotDays([d("2026-12-26")], now, (k) => k).some((x) => x.key === "none")).toBe(false);
  });

  it("the older addresses still work, a word nobody knows shows everything", () => {
    expect([readDue("overdue", now), readDue("week", now), readDue("all", now), readDue(undefined, now)]).toEqual(["late", "week", null, null]);
    expect(isIn(bucketOf(d("2027-01-01"), now), "week")).toBe(true);
    expect(isIn(bucketOf(d("2026-12-20"), now), "week")).toBe(false);
  });
});

it("an hour nobody agreed is not said, a day that has passed is late", () => {
  expect(whenDue(d("2026-12-26T07:00:00Z"), now)).toEqual({ text: "today", late: false });
  expect(whenDue(d("2026-12-27T07:00:00Z"), now)).toEqual({ text: "tomorrow", late: false });
  expect(whenDue(d("2026-12-24T07:00:00Z"), now)).toEqual({ text: "2 days late", late: true });
});

it("the date field shows the day of the page, not the one in London", () => {
  expect([dateValue("2026-12-30T23:41:00Z"), dateValue(new Date("2026-12-30T09:00:00Z")), dateValue("2026-12-30"), dateValue(null)]).toEqual(["2026-12-31", "2026-12-30", "2026-12-30", ""]);
});

it("a title does not repeat the name that stands beside it", () => {
  expect(withoutName("Follow up the offer (day 2): Kiss Anna", ["Minta Kft.", "Kiss Anna"])).toBe("Follow up the offer (day 2)");
  expect(withoutName("Kiss Anna", ["Kiss Anna"])).toBe("Kiss Anna");
  expect(withoutName("Ask Kiss Anna", ["Kiss Anna", null])).toBe("Ask Kiss Anna");
});
