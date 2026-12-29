import { describe, expect, it } from "vitest";
import { deletesTonight, keepChoices, keepWords } from "./keep";

describe("keepChoices", () => {
  it("never offers less than the least or more than the most", () => {
    const c = keepChoices({ months: 24, least: 24, most: 120 });
    expect(c[0]).toBe(24);
    expect(c.at(-1)).toBe(120);
  });
  it("keeps the time in force, also when it isn't a round one", () => {
    expect(keepChoices({ months: 50, least: 12, most: 72 })).toEqual([
      12, 18, 24, 36, 48, 50, 60, 72,
    ]);
  });
});
it("keepWords says years when it is whole years", () => {
  expect([24, 18, 12].map(keepWords)).toEqual([
    { unit: "years", n: 2 },
    { unit: "months", n: 18 },
    { unit: "years", n: 1 },
  ]);
});

describe("deletesTonight", () => {
  it("is true when a time gets shorter", () => {
    expect(deletesTonight("contracts", 72, 36)).toBe(true);
    expect(deletesTonight("contracts", 72, 72)).toBe(false);
    expect(deletesTonight("contracts", 36, 72)).toBe(false);
  });
  it("is never true for cases and plans for changes: those already closed keep their time", () => {
    expect(deletesTonight("cases", 72, 6)).toBe(false);
    expect(deletesTonight("changes", 72, 6)).toBe(false);
  });
});
