import { describe, expect, it } from "vitest";
import { bucketDays, percent, resolvePeriod, toCsv } from "./report";

describe("reports helpers", () => {
  const today = "2026-12-02";
  it("offers presets, everything since the start, and chosen dates", () => {
    expect(resolvePeriod({ period: "7" }, today, "2026-01-10")).toEqual({
      period: 7,
      from: "2026-11-26",
      to: today,
    });
    expect(resolvePeriod({ period: "5" }, today, "2026-01-10").period).toBe(7);
    expect(resolvePeriod({ period: "all" }, today, "2026-01-10")).toEqual({
      period: "all",
      from: "2026-01-10",
      to: today,
    });
    expect(
      resolvePeriod(
        { period: "custom", from: "2026-03-01", to: "2026-03-31" },
        today,
        "2026-01-10",
      ),
    ).toEqual({ period: "custom", from: "2026-03-01", to: "2026-03-31" });
  });
  it("never goes before the business started or past today", () => {
    expect(resolvePeriod({ period: "90" }, today, "2026-11-30").from).toBe("2026-11-30");
    expect(
      resolvePeriod(
        { period: "custom", from: "2020-01-01", to: "2030-01-01" },
        today,
        "2026-01-10",
      ),
    ).toEqual({ period: "custom", from: "2026-01-10", to: today });
    expect(
      resolvePeriod(
        { period: "custom", from: "2026-05-01", to: "2026-04-01" },
        today,
        "2026-01-10",
      ),
    ).toEqual({ period: "custom", from: "2026-04-01", to: "2026-05-01" });
  });
  it("groups long periods into weeks and months", () => {
    const series = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        date: new Date(Date.UTC(2026, 0, 5 + i)).toISOString().slice(0, 10),
        due: 1,
        completed: 1,
      }));
    expect(bucketDays(series(30)).granularity).toBe("day");
    const weeks = bucketDays(series(140));
    expect(weeks.granularity).toBe("week");
    expect(weeks.buckets[0]).toMatchObject({ start: "2026-01-05", end: "2026-01-11", due: 7 });
    const months = bucketDays(series(800));
    expect(months.granularity).toBe("month");
    expect(months.buckets[0]).toMatchObject({ start: "2026-01-05", end: "2026-01-31", due: 27 });
  });
  it("only gives a percentage when there is something to measure", () => {
    expect(percent(3, 4)).toBe(75);
    expect(percent(0, 0)).toBeNull();
  });
  it("writes safe CSV", () => {
    expect(
      toCsv([
        ["a", 'say "hi"', "x,y"],
        [1, null, "=SUM(A1)"],
      ]),
    ).toBe('a,"say ""hi""","x,y"\r\n1,,\'=SUM(A1)');
  });
  it("neutralises cells that start with a tab or carriage return", () => {
    expect(toCsv([["\t=1+1"]])).toBe("'\t=1+1");
    expect(toCsv([["\r=1+1"]])).toBe('"\'\r=1+1"');
  });
});

describe("resolvePeriod calendar presets", () => {
  // Wednesday 10/12/2026
  const today = "2026-12-10";
  const since = "2026-01-01";
  it("this week runs Monday to today; last week Monday to Sunday", () => {
    expect(resolvePeriod({ period: "week" }, today, since)).toEqual({
      period: "week",
      from: "2026-12-07",
      to: "2026-12-10",
    });
    expect(resolvePeriod({ period: "lastWeek" }, today, since)).toEqual({
      period: "lastWeek",
      from: "2026-11-30",
      to: "2026-12-06",
    });
  });
  it("this month runs from the 1st to today; last month is the whole previous month", () => {
    expect(resolvePeriod({ period: "month" }, today, since)).toEqual({
      period: "month",
      from: "2026-12-01",
      to: "2026-12-10",
    });
    expect(resolvePeriod({ period: "lastMonth" }, "2026-03-15", since)).toEqual({
      period: "lastMonth",
      from: "2026-02-01",
      to: "2026-02-28",
    });
  });
  it("never starts before the business did, and uses the given default", () => {
    expect(resolvePeriod({ period: "lastMonth" }, today, "2026-11-20").from).toBe("2026-11-20");
    expect(resolvePeriod({}, today, since, "lastWeek").period).toBe("lastWeek");
  });
});
