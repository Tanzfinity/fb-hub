import { describe, expect, it } from "vitest";
import { bpToInput, MAX_PENCE, parsePercent, parsePounds, penceToInput } from "./money";

describe("parsePounds", () => {
  it.each([
    ["1240", 124_000],
    ["1,240.00", 124_000],
    ["£1,240.5", 124_050],
    [" £ 0.07 ", 7],
    ["1,000,000,000", MAX_PENCE],
    ["0.29", 29],
    ["1 250", 125_000],
    ["£1 234 567.50", 123_456_750],
    ["1\u00a0250", 125_000],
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
    // a space only where thousands go: "12 50" may be £12.50
    "12 50",
    "1 25",
    "1250 000",
    "1 250,000",
    "1  250",
    "12. 50",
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
    expect(penceToInput(-1_250)).toBe("-12.50");
  });
});

describe("parsePercent", () => {
  it.each([
    ["72.5", 7_250],
    ["4 %", 400],
    ["0", 0],
    ["100", 10_000],
    ["0.29", 29],
    ["28.05", 2_805],
    ["", null],
  ])("reads %s", (typed, bp) => {
    expect(parsePercent(typed)).toEqual({ ok: true, bp });
    if (bp !== null) expect(parsePercent(bpToInput(bp))).toEqual({ ok: true, bp });
  });
  it.each(["100.01", "-4", "4.125", "%", "four", "1,5"])("refuses %s", (typed) => {
    expect(parsePercent(typed)).toEqual({ ok: false });
  });
});
