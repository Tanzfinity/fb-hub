import { describe, expect, it } from "vitest";
import { firstView, viewsFor, type ViewAccess } from "./views";

const access = (over: Partial<ViewAccess> = {}): ViewAccess => ({
  whole: false,
  properties: 1,
  budget: true,
  approveBudget: false,
  bills: true,
  manage: false,
  week: "answer",
  ...over,
});

describe("the first screen", () => {
  it("one property and its budget: the month", () => {
    expect(firstView(access(), null)).toBe("month");
  });
  it("neither bills nor budgets, only the figures: the week", () => {
    expect(firstView(access({ bills: false, budget: false }), null)).toBe("week");
  });
  it("the week only opens first when its answer can be told, and is only there with something in it", () => {
    const reader = { bills: false, budget: false };
    expect(firstView(access({ ...reader, week: "some" }), null)).toBe("month");
    expect(firstView(access({ ...reader, week: null }), "week")).toBe("month");
    expect(firstView(access({ ...reader, week: "some" }), "week")).toBe("week");
    expect(viewsFor(access({ week: null }))).toEqual(["month"]);
  });
  it("more than one property: the business; the whole business with one property: the month", () => {
    expect(firstView(access({ properties: 3 }), null)).toBe("business");
    expect(firstView(access({ whole: true, properties: 3, approveBudget: true }), null)).toBe(
      "business",
    );
    expect(firstView(access({ whole: true, approveBudget: true }), null)).toBe("month");
  });
  it("what the business chose for the role, when that screen has something for the person", () => {
    expect(firstView(access(), "week")).toBe("week");
    expect(firstView(access(), "business")).toBe("month");
    expect(firstView(access({ properties: 2 }), "month")).toBe("month");
    expect(firstView(access(), "nonsense")).toBe("month");
  });
  it("offers only screens with something in them", () => {
    expect(viewsFor(access())).toEqual(["month", "week"]);
    expect(viewsFor(access({ properties: 2 }))).toEqual(["month", "week", "business"]);
  });
});
