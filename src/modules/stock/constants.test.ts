import { describe, expect, it } from "vitest";
import {
  formatQuantity,
  latestCounts,
  orderList,
  parseQuantity,
  stockLevel,
  suggestedOrder,
  valuePence,
} from "./constants";

describe("parseQuantity", () => {
  it("accepts whole numbers, up to 3 decimals and thousands separators", () => {
    expect(parseQuantity("12")).toBe(12);
    expect(parseQuantity("0.5")).toBe(0.5);
    expect(parseQuantity("1,250.125")).toBe(1250.125);
    expect(parseQuantity(" 3 ")).toBe(3);
  });
  it("rejects negatives, text, too many decimals and huge numbers", () => {
    expect(parseQuantity("-1")).toBeNull();
    expect(parseQuantity("abc")).toBeNull();
    expect(parseQuantity("1.2345")).toBeNull();
    expect(parseQuantity("2000000")).toBeNull();
    expect(parseQuantity("")).toBeNull();
  });
});

describe("formatQuantity", () => {
  it("formats in en-GB", () => {
    expect(formatQuantity(1000)).toBe("1,000");
    expect(formatQuantity(2.5)).toBe("2.5");
    expect(formatQuantity(null)).toBe("—");
  });
});

describe("stockLevel", () => {
  const base = { par_level: 10, reorder_level: 4, unit: "each" as const };
  it("knows out, low, ok and untracked", () => {
    expect(stockLevel({ ...base, on_hand: 0 })).toBe("out");
    expect(stockLevel({ ...base, on_hand: -1 })).toBe("out");
    expect(stockLevel({ ...base, on_hand: 4 })).toBe("low");
    expect(stockLevel({ ...base, on_hand: 5 })).toBe("ok");
    expect(stockLevel({ ...base, reorder_level: null, on_hand: 5 })).toBe("untracked");
  });
});

describe("suggestedOrder", () => {
  it("orders back up to par, in whole units for countable items", () => {
    expect(suggestedOrder({ on_hand: 3.4, par_level: 10, reorder_level: 4, unit: "bottle" })).toBe(
      7,
    );
    expect(suggestedOrder({ on_hand: 3, par_level: 10, reorder_level: 4, unit: "each" })).toBe(7);
  });
  it("keeps decimals for weights and volumes", () => {
    expect(suggestedOrder({ on_hand: 1.25, par_level: 5, reorder_level: 2, unit: "kg" })).toBe(
      3.75,
    );
  });
  it("counts a negative balance as nothing left", () => {
    expect(suggestedOrder({ on_hand: -2, par_level: 6, reorder_level: 2, unit: "each" })).toBe(6);
  });
  it("uses twice the reorder level without a par level", () => {
    expect(suggestedOrder({ on_hand: 1, par_level: null, reorder_level: 3, unit: "each" })).toBe(5);
  });
  it("is null above the reorder level or without one", () => {
    expect(
      suggestedOrder({ on_hand: 5, par_level: 10, reorder_level: 4, unit: "each" }),
    ).toBeNull();
    expect(
      suggestedOrder({ on_hand: 0, par_level: 10, reorder_level: null, unit: "each" }),
    ).toBeNull();
  });
});

describe("valuePence", () => {
  it("rounds to the penny", () => {
    expect(valuePence(2.5, 199)).toBe(498);
    expect(valuePence(-2, 180)).toBe(-360);
  });
});

describe("orderList", () => {
  it("groups items that need ordering by supplier, unknown suppliers last", () => {
    const items = [
      {
        name: "Oat milk",
        supplier_id: "s1",
        on_hand: 1,
        par_level: 12,
        reorder_level: 4,
        unit: "litre" as const,
      },
      {
        name: "Butter",
        supplier_id: "s1",
        on_hand: 0,
        par_level: 5,
        reorder_level: 2,
        unit: "kg" as const,
      },
      {
        name: "Gin",
        supplier_id: "s2",
        on_hand: 9,
        par_level: 12,
        reorder_level: 3,
        unit: "bottle" as const,
      },
      {
        name: "Bin bags",
        supplier_id: null,
        on_hand: 1,
        par_level: 4,
        reorder_level: 2,
        unit: "pack" as const,
      },
    ];
    const names: Record<string, string> = { s1: "Dairy Direct", s2: "Wine Co" };
    const groups = orderList(items, (id) => names[id]);
    expect(groups.map((g) => g.supplier)).toEqual(["Dairy Direct", null]);
    expect(groups[0].lines.map((l) => [l.name, l.suggested])).toEqual([
      ["Butter", 5],
      ["Oat milk", 11],
    ]);
    expect(groups[1].lines[0].suggested).toBe(3);
  });
});

describe("latestCounts", () => {
  it("keeps the latest count per item", () => {
    const counts = latestCounts([
      { item_id: "a", quantity: 3, counted_at: "2026-12-04T10:00:00Z" },
      { item_id: "a", quantity: 5, counted_at: "2026-12-04T10:05:00Z" },
      { item_id: "b", quantity: 1, counted_at: "2026-12-04T09:00:00Z" },
    ]);
    expect(counts.get("a")).toBe(5);
    expect(counts.get("b")).toBe(1);
  });
});
