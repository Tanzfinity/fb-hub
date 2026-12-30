import { describe, expect, it } from "vitest";
import { onOrder, stillToOrder, type OpenOrder } from "./orders";

const order = (lines: [string, number][]): OpenOrder => ({
  id: "o",
  supplier_id: "s",
  supplier: "Vale Dairy",
  ordered_on: "2026-12-02",
  expected_on: null,
  started: false,
  lines: lines.map(([item_id, to_come]) => ({
    item_id,
    name: item_id,
    unit: "kg",
    quantity: 10,
    arrived: 0,
    to_come,
  })),
});

describe("orders on their way", () => {
  it("adds one item up over the orders, without part-numbers going wrong", () => {
    const sum = onOrder([
      order([
        ["milk", 0.1],
        ["beef", 0],
      ]),
      order([["milk", 0.2]]),
    ]);
    expect([...sum]).toEqual([["milk", 0.3]]);
  });
  it("asks only for the rest", () => {
    expect(stillToOrder(10, undefined)).toBe(10);
    expect(stillToOrder(10, 4.5)).toBe(5.5);
    expect(stillToOrder(10, 10)).toBeNull();
    expect(stillToOrder(10, 12)).toBeNull();
  });
});
