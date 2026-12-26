import { describe, expect, it } from "vitest";
import { daysToAsk, missingByProperty, type MonthRow } from "./missing";

const row = (over: Partial<MonthRow>): MonthRow => ({
  location_id: "a",
  area: "shared",
  line: "rent",
  status: "missing",
  source: "not_entered",
  ...over,
});

describe("missingByProperty", () => {
  it("lists each line once, in the order of the profit and loss, and only what stops a month", () => {
    const list = missingByProperty([
      row({ line: "rent" }),
      row({ line: "wages", area: "rooms", status: "not_connected" }),
      row({ line: "wages", area: "shared", status: "not_connected" }),
      row({ line: "sales_rooms", status: "ok", source: "typed" }),
      row({ line: "energy", status: "held_by_business", source: "business_wide" }),
      row({ line: "stock_food", status: "estimate", source: "stock" }),
      row({ line: "sales_spa", status: "choose_source", source: "typed_and_spa" }),
    ]);
    expect(list.get("a")).toEqual([
      { line: "sales_spa", status: "choose_source", source: "typed_and_spa", fix: "sources" },
      { line: "wages", status: "not_connected", source: "not_entered", fix: "sources" },
      { line: "rent", status: "missing", source: "not_entered", fix: "costs" },
    ]);
  });

  it("says nothing about pay that is hidden: it is not missing", () => {
    expect(
      missingByProperty([
        row({ line: "wages", area: "all", status: "hidden", source: "shown_when_locked" }),
      ]).size,
    ).toBe(0);
  });

  it("sends each gap to the screen that closes it", () => {
    const fixOf = (over: Partial<MonthRow>) => missingByProperty([row(over)]).get("a")?.[0].fix;
    expect(fixOf({ line: "sales_other", source: "not_entered" })).toBe("sales");
    // chosen: takings. Typing a month here would be refused.
    expect(fixOf({ line: "sales_other", source: "takings" })).toBe("takings");
    expect(fixOf({ line: "sales_events", source: "events" })).toBe("events");
    expect(fixOf({ line: "sales_spa", source: "spa_not_completed" })).toBe("spa");
    expect(fixOf({ line: "stock_food", source: "stock" })).toBe("stock");
    // Stock counts it and has nothing: a bill would be refused.
    expect(fixOf({ line: "stock_food", source: "stock_not_entered" })).toBe("stock");
    expect(fixOf({ line: "stock_food", source: "not_entered" })).toBe("costs");
    expect(fixOf({ line: "repairs", source: "maintenance" })).toBe("maintenance");
    expect(fixOf({ line: "repairs", source: "maintenance", status: "not_connected" })).toBe(
      "sources",
    );
    // Hours with no pay rate are corrected in Pay; anything else about pay in the set-up.
    expect(fixOf({ line: "wages", source: "clock_no_department" })).toBe("pay");
    expect(fixOf({ line: "energy" })).toBe("costs");
    expect(fixOf({ line: "wages" })).toBe("sources");
  });

  it("a cost the business pays for the property is entered once, for the whole business", () => {
    const held = (place: string, line: string) => place === "a" && line === "rent";
    const list = missingByProperty([row({}), row({ line: "energy" })], held).get("a");
    expect(list).toMatchObject([
      { line: "energy", fix: "costs" },
      { line: "rent", fix: "business" },
    ]);
  });

  it("asks only for days whose sales are not already missing for the whole month", () => {
    const gaps = missingByProperty([row({ line: "sales_rooms", source: "takings" })]).get("a");
    const days = [
      { day: "2026-11-03", sales: ["sales_rooms"] },
      { day: "2026-11-04", sales: ["sales_rooms", "sales_other"] },
    ];
    expect(daysToAsk(days, gaps)).toEqual(["2026-11-04"]);
    expect(daysToAsk(days, undefined)).toEqual(["2026-11-03", "2026-11-04"]);
  });

  it("employer costs follow wages, so they are listed only without them", () => {
    const lines = (...x: string[]) =>
      missingByProperty(x.map((line) => row({ line, source: "clock" })))
        .get("a")
        ?.map((m) => m.line);
    expect(lines("employer_costs", "wages", "agency")).toEqual(["wages", "agency"]);
    expect(lines("employer_costs")).toEqual(["employer_costs"]);
  });

  it("keeps a row of the business itself, and counts choose_source over missing", () => {
    const list = missingByProperty([
      row({ location_id: null, line: "wages", status: "missing" }),
      row({ location_id: null, line: "wages", status: "choose_source", source: "bills_and_clock" }),
    ]);
    expect(list.get(null)).toMatchObject([{ status: "choose_source" }]);
  });
});
