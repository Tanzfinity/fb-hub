import { describe, expect, it } from "vitest";
import {
  EVENT_STATUSES,
  NEXT_STATUSES,
  groupBySection,
  guestsToCater,
  isClosed,
  parseWhole,
  sheetTotalPence,
} from "./constants";

describe("events constants", () => {
  it("every status has its allowed moves, none to itself", () => {
    for (const s of EVENT_STATUSES) {
      expect(NEXT_STATUSES[s].length).toBeGreaterThan(0);
      expect(NEXT_STATUSES[s]).not.toContain(s);
    }
    expect(NEXT_STATUSES.cancelled).toEqual(["enquiry"]);
    expect(NEXT_STATUSES.enquiry).not.toContain("completed");
  });

  it("closed means completed or cancelled", () => {
    expect(isClosed("completed")).toBe(true);
    expect(isClosed("cancelled")).toBe(true);
    expect(isClosed("confirmed")).toBe(false);
  });

  it("parses whole numbers", () => {
    expect(parseWhole("")).toBeNull();
    expect(parseWhole(null)).toBeNull();
    expect(parseWhole(" 120 ")).toBe(120);
    expect(parseWhole("1,200")).toBe(1200);
    expect(parseWhole("12.5")).toBeNaN();
    expect(parseWhole("-3")).toBeNaN();
  });

  it("totals priced lines, treating a missing quantity as one", () => {
    expect(
      sheetTotalPence([
        { quantity: 100, unit_price_pence: 6500 },
        { quantity: null, unit_price_pence: 25000 },
        { quantity: 4, unit_price_pence: null },
      ]),
    ).toBe(675000);
  });

  it("groups lines in section order", () => {
    const g = groupBySection([
      { section: "drinks" as const, id: 1 },
      { section: "timings" as const, id: 2 },
      { section: "drinks" as const, id: 3 },
    ]);
    expect(g.map((x) => x.section)).toEqual(["timings", "drinks"]);
    expect(g[1].lines.map((l) => l.id)).toEqual([1, 3]);
  });

  it("caters for final numbers when known", () => {
    expect(guestsToCater({ guests: 100, final_guests: null })).toBe(100);
    expect(guestsToCater({ guests: 100, final_guests: 96 })).toBe(96);
  });
});
