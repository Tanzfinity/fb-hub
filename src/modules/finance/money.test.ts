import { describe, expect, it } from "vitest";
import { MAX_PENCE, parsePounds, penceToInput } from "./money";

describe("parsePounds", () => {
  it.each([
    ["1240", 124_000],
    ["1,240.00", 124_000],
    ["£1,240.5", 124_050],
    [" £ 0.07 ", 7],
    ["1,000,000,000", MAX_PENCE],
    ["0.29", 29],
    ["1234567.89", 123_456_789],
  ])("reads %s", (typed, pence) => {
    expect(parsePounds(typed)).toEqual({ ok: true, pence });
  });

  it("keeps £0 and an empty box apart: £0 is an amount, empty is not entered", () => {
    expect(parsePounds("0")).toEqual({ ok: true, pence: 0 });
    expect(parsePounds("£0.00")).toEqual({ ok: true, pence: 0 });
    expect(parsePounds("")).toEqual({ ok: true, pence: null });
    expect(parsePounds("  ")).toEqual({ ok: true, pence: null });
    expect(parsePounds(null)).toEqual({ ok: true, pence: null });
  });

  it.each([
    "-5",
    "(5)",
    "12.345",
    "12,50",
    "1,24,000",
    "1.240,00",
    "12k",
    "£",
    "1e5",
    "1 240,5",
    "€5",
    "1,000,000,000.01",
  ])("refuses %s instead of guessing", (typed) => {
    expect(parsePounds(typed)).toEqual({ ok: false });
  });
});

describe("penceToInput", () => {
  it("fills a box with what can be read back", () => {
    for (const pence of [0, 7, 29, 124_050, MAX_PENCE])
      expect(parsePounds(penceToInput(pence))).toEqual({ ok: true, pence });
    expect(penceToInput(124_050)).toBe("1240.50");
    expect(penceToInput(null)).toBe("");
  });
});
