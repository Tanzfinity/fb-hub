import { describe, expect, it } from "vitest";
import { breakEdit } from "./break-edit";

describe("breakEdit", () => {
  it("adding needs no note", () => {
    expect(breakEdit({ current: 20, next: 30, spanMinutes: 480, young: false })).toEqual({
      next: 30,
      needsNote: false,
      noBreakWarning: false,
    });
  });
  it("reducing needs a note", () => {
    expect(breakEdit({ current: 30, next: 20, spanMinutes: 480, young: false }).needsNote).toBe(
      true,
    );
  });
  it("removing on a 7 h shift warns", () => {
    const r = breakEdit({ current: 30, next: 0, spanMinutes: 420, young: false });
    expect(r).toEqual({ next: 0, needsNote: true, noBreakWarning: true });
  });
  it("removing on a 5 h shift warns only for under-18s", () => {
    expect(breakEdit({ current: 30, next: 0, spanMinutes: 300, young: false }).noBreakWarning).toBe(
      false,
    );
    expect(breakEdit({ current: 30, next: 0, spanMinutes: 300, young: true }).noBreakWarning).toBe(
      true,
    );
  });
  it("clamps to 0–600", () => {
    expect(breakEdit({ current: 30, next: -5, spanMinutes: 300, young: false }).next).toBe(0);
    expect(breakEdit({ current: 30, next: 700, spanMinutes: 900, young: false }).next).toBe(600);
  });
});
