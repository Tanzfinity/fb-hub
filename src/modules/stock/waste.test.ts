import { describe, expect, it } from "vitest";
import { filterItems, mondayOf, oftenWasted, topWaste, wasteWeekTotals } from "./waste";

describe("mondayOf", () => {
  it("returns the same day for a Monday", () => {
    expect(mondayOf("2026-12-07")).toBe("2026-12-07");
  });
  it("goes back to Monday from later in the week, across a month end", () => {
    expect(mondayOf("2026-12-13")).toBe("2026-12-07");
    expect(mondayOf("2026-12-02")).toBe("2026-11-30");
  });
  it("returns null for a date that is not real", () => {
    expect(mondayOf("2026-02-30")).toBeNull();
    expect(mondayOf("rubbish")).toBeNull();
  });
});

const rows = [
  { item_id: "a", records: 1, quantity: 0.5, value_pence: 750, prev_value_pence: 1500 },
  { item_id: "b", records: 2, quantity: 3, value_pence: 560, prev_value_pence: 0 },
  { item_id: "c", records: 0, quantity: 0, value_pence: 0, prev_value_pence: 2200 },
  { item_id: "d", records: 1, quantity: 1, value_pence: 90, prev_value_pence: 0 },
  { item_id: "e", records: 1, quantity: 1, value_pence: 80, prev_value_pence: 0 },
  { item_id: "f", records: 1, quantity: 1, value_pence: 70, prev_value_pence: 0 },
  { item_id: "g", records: 1, quantity: 1, value_pence: 60, prev_value_pence: 0 },
];

describe("topWaste", () => {
  it("keeps the five most costly items wasted this week, highest first", () => {
    expect(topWaste(rows).map((r) => r.item_id)).toEqual(["a", "b", "d", "e", "f"]);
  });
  it("leaves out items wasted only in the week before", () => {
    expect(topWaste(rows, 10).some((r) => r.item_id === "c")).toBe(false);
  });
  it("counts an item with no cost if it was wasted this week", () => {
    const free = [{ item_id: "z", records: 2, quantity: 2, value_pence: 0, prev_value_pence: 0 }];
    expect(topWaste(free)).toHaveLength(1);
  });
});

describe("wasteWeekTotals", () => {
  it("adds up this week and the week before", () => {
    expect(wasteWeekTotals(rows)).toEqual({ valuePence: 1610, prevValuePence: 3700, records: 7 });
  });
  it("is all zero with nothing wasted", () => {
    expect(wasteWeekTotals([])).toEqual({ valuePence: 0, prevValuePence: 0, records: 0 });
  });
});

describe("oftenWasted", () => {
  it("orders items by how often they were wasted, then most recent, and keeps the limit", () => {
    const moves = [
      { item_id: "x", occurred_at: "2026-12-10T10:00:00Z" },
      { item_id: "y", occurred_at: "2026-12-11T10:00:00Z" },
      { item_id: "x", occurred_at: "2026-12-01T10:00:00Z" },
      { item_id: "z", occurred_at: "2026-12-12T10:00:00Z" },
    ];
    expect(oftenWasted(moves, 2)).toEqual(["x", "z"]);
  });
});

describe("filterItems", () => {
  const items = [
    { id: "1", name: "Oat milk" },
    { id: "2", name: "Whole milk" },
    { id: "3", name: "Coffee beans" },
  ];
  it("matches any part of the name, ignoring case and spaces at the ends", () => {
    expect(filterItems(items, " MILK ").map((i) => i.id)).toEqual(["1", "2"]);
  });
  it("returns everything for an empty search", () => {
    expect(filterItems(items, "")).toHaveLength(3);
  });
});
