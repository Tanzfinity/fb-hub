import { describe, expect, it } from "vitest";
import { happyShare, parseGuestSummary, repeatCauses } from "./patterns";

const period = (byCause: Record<string, number>) => ({
  complaints: 0,
  requests: 0,
  cost_pence: 0,
  happy: 0,
  not_happy: 0,
  unknown: 0,
  by_cause: byCause,
  by_area: {},
  by_weekday: [0, 0, 0, 0, 0, 0, 0],
});

describe("parseGuestSummary", () => {
  it("fills missing figures with zeros and seven weekdays", () => {
    const s = parseGuestSummary({});
    expect(s.current.complaints).toBe(0);
    expect(s.previous.cost_pence).toBe(0);
    expect(s.current.by_weekday).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(s.current.by_cause).toEqual({});
  });

  it("keeps known causes and areas and drops unknown keys", () => {
    const s = parseGuestSummary({
      current: { complaints: 4, by_cause: { wait_time: 3, bogus: 9 }, by_area: { bar: 1, x: 2 } },
    });
    expect(s.current.complaints).toBe(4);
    expect(s.current.by_cause).toEqual({ wait_time: 3 });
    expect(s.current.by_area).toEqual({ bar: 1 });
  });
});

describe("repeatCauses", () => {
  it("flags a cause with 3 or more this period and more than before, biggest first", () => {
    const s = parseGuestSummary({
      current: period({ wait_time: 3, staff: 5, noise: 3, price: 2 }),
      previous: period({ staff: 1, noise: 3 }),
    });
    expect(repeatCauses(s)).toEqual([
      { cause: "staff", now: 5, before: 1 },
      { cause: "wait_time", now: 3, before: 0 },
    ]);
  });

  it("flags nothing in a quiet week", () => {
    expect(repeatCauses(parseGuestSummary({}))).toEqual([]);
  });
});

describe("happyShare", () => {
  it("is the whole percent of happy guests among known outcomes", () => {
    expect(happyShare({ happy: 3, not_happy: 1 })).toBe(75);
    expect(happyShare({ happy: 2, not_happy: 1 })).toBe(67);
  });
  it("is null when no outcome is known", () => {
    expect(happyShare({ happy: 0, not_happy: 0 })).toBeNull();
  });
});
