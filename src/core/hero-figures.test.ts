import { describe, expect, it } from "vitest";
import { checksLeft, firstUnchecked, largestKind, outOfRange } from "./hero-figures";

describe("checksLeft", () => {
  it("is the checklists not yet completed today", () => {
    expect(checksLeft({ done: 3, total: 8, problem: 2 })).toBe(5);
    expect(checksLeft({ done: 0, total: 0, problem: 0 })).toBe(0);
  });
});

describe("largestKind", () => {
  it("names the kind with the most items, the first listed on a tie", () => {
    expect(largestKind({ sops: 1, leave: 6, swaps: 6 })).toEqual({ kind: "leave", count: 6 });
  });
  it("is null when nothing is waiting", () => {
    expect(largestKind({ sops: 0, leave: 0 })).toBeNull();
  });
});

describe("firstUnchecked", () => {
  const equipment = [{ id: "a" }, { id: "b" }, { id: "c" }];
  it("counts equipment with no reading today and finds the first one", () => {
    expect(firstUnchecked(equipment, new Set(["a"]))).toEqual({ count: 2, firstId: "b" });
  });
  it("is zero with no first id when everything has a reading", () => {
    expect(firstUnchecked(equipment, new Set(["a", "b", "c"]))).toEqual({
      count: 0,
      firstId: null,
    });
  });
});

describe("outOfRange", () => {
  it("counts readings outside the limits", () => {
    expect(outOfRange([{ in_range: true }, { in_range: false }, { in_range: false }])).toBe(2);
    expect(outOfRange([])).toBe(0);
  });
});
