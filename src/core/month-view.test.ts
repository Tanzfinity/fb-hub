import { describe, expect, it } from "vitest";
import { monthView } from "./month-view";

const view = (month: unknown, since = "2007-03-14T10:00:00Z", today = "2027-01-15") =>
  monthView({ month, since, today, path: "/x", keep: { view: "recent" } });

describe("monthView", () => {
  it("shows the latest records until a month is chosen, then steps back from this month", () => {
    const v = view(undefined);
    expect(v.month).toBeNull();
    expect(v.previous).toBe("/x?view=recent&month=2027-01");
    expect(v.next).toBeNull();
    expect(v.latest).toBeNull();
  });
  it("opens a month twenty years back, in London time", () => {
    const v = view("2007-07");
    expect(v.month).toEqual({
      first: "2007-07-01",
      after: "2007-08-01",
      from: "2007-06-30T23:00:00.000Z",
      to: "2007-07-31T23:00:00.000Z",
    });
    expect(v.previous).toBe("/x?view=recent&month=2007-06");
    expect(v.next).toBe("/x?view=recent&month=2007-08");
    expect(v.latest).toBe("/x?view=recent");
  });
  it("stops at the month the business started, and goes from this month to the latest", () => {
    expect(view("2007-03").previous).toBeNull();
    expect(view("2027-01").next).toBe("/x?view=recent");
    expect(view("2026-12").next).toBe("/x?view=recent&month=2027-01");
  });
  it("ignores a month to come and anything that is not a month", () => {
    for (const m of ["2027-02", "2026-13", "July", ["2026-01"], ""])
      expect(view(m).month).toBeNull();
  });
});
