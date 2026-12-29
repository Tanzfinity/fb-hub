import { describe, expect, it } from "vitest";
import { gapOf, spansOf, startsLater, weekOf, yearMonths } from "./headcount";

const post = { now: 7, in_post: 4, coming: 1, open: 1 };
describe("gapOf", () => {
  it("counts an open vacancy and somebody on the way once each", () => {
    expect(gapOf(post)).toEqual({ kind: "short", n: 1 });
    expect(gapOf({ ...post, open: 2 })).toEqual({ kind: "even", n: 0 });
    expect(gapOf({ ...post, in_post: 7 })).toEqual({ kind: "over", n: 2 });
  });
  it("says nothing about a position nobody planned, and plans of nobody are plans", () => {
    expect(gapOf({ ...post, now: null })).toBeNull();
    expect(gapOf({ now: 0, in_post: 1, coming: 0, open: 0 })).toEqual({ kind: "over", n: 1 });
  });
});

describe("spansOf", () => {
  const p = (places: number) => ({ places, hours: places * 40 });
  it("joins months with the same plan, and keeps a month without one apart from none", () => {
    const planned = [null, null, ...Array(8).fill(p(7)), p(0), p(0)];
    expect(spansOf("2026-01-01", planned)).toEqual([
      { from: "2026-01-01", to: "2026-02-01", plan: null },
      { from: "2026-03-01", to: "2026-10-01", plan: p(7) },
      { from: "2026-11-01", to: "2026-12-01", plan: p(0) },
    ]);
  });
});

it("yearMonths crosses the calendar year", () => {
  const m = yearMonths("2026-04-01");
  expect([m[0], m[8], m[9], m[11], m.length]).toEqual([
    "2026-04-01",
    "2026-12-01",
    "2027-01-01",
    "2027-03-01",
    12,
  ]);
});

describe("weekOf", () => {
  it("is the month's hours for each seven days, and only the days so far of this month", () => {
    expect(weekOf(30 * 60 * 4, "2026-02-01", "2026-12-29")).toBe(30);
    expect(weekOf(600, "2026-12-01", "2026-12-07")).toBe(10);
  });
  it("is nothing, not 0, when no hours were recorded", () => {
    expect(weekOf(null, "2026-02-01", "2026-12-29")).toBeNull();
  });
});

describe("startsLater", () => {
  const change = { from: "2027-01-01", places: 9 };
  it("is the first change when there is no plan today", () => {
    expect(startsLater({ now: null, changes: [change] })).toBe(change);
    expect(startsLater({ now: null, changes: [] })).toBeNull();
    expect(startsLater({ now: 0, changes: [change] })).toBeNull();
  });
});
