import { describe, expect, it } from "vitest";
import { addDigit, countdown, kioskActions, orFailed, workedFor } from "./kiosk-pad";

describe("addDigit", () => {
  it("stops at four digits", () => {
    expect(addDigit("482", "7")).toBe("4827");
    expect(addDigit("4827", "1")).toBe("4827");
  });
  it("ignores anything that is not a digit", () => {
    expect(addDigit("4", "x")).toBe("4");
  });
});

describe("kioskActions", () => {
  it("offers only clock in when out", () => {
    expect(kioskActions("out")).toEqual(["in"]);
  });
  it("offers a break or clock out when in", () => {
    expect(kioskActions("in")).toEqual(["break_start", "out"]);
  });
  it("offers end break or clock out on a break", () => {
    expect(kioskActions("break")).toEqual(["break_end", "out"]);
  });
});

describe("countdown", () => {
  it("shows minutes and seconds", () => {
    expect(countdown(102)).toBe("1:42");
    expect(countdown(9)).toBe("0:09");
    expect(countdown(-3)).toBe("0:00");
  });
});

describe("workedFor", () => {
  it("gives hours and minutes since a time", () => {
    const now = new Date("2026-12-09T12:31:00Z").getTime();
    expect(workedFor("2026-12-09T08:58:00Z", now)).toEqual({ hours: 3, minutes: 33 });
    expect(workedFor("2026-12-09T12:40:00Z", now)).toEqual({ hours: 0, minutes: 0 });
  });
});

describe("orFailed", () => {
  it("passes a reply through", async () => {
    expect(await orFailed(async () => ({ ok: true as const }))).toEqual({ ok: true });
  });

  it("turns a lost connection into a 'failed' reply so the tablet stays on the keypad", async () => {
    expect(
      await orFailed(async () => {
        throw new TypeError("Failed to fetch");
      }),
    ).toEqual({ ok: false, error: "failed" });
  });
});
