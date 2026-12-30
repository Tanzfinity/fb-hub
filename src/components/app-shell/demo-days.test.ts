import { describe, expect, it } from "vitest";
import { demoDaysLeft } from "./demo-days";

describe("the days left of a demo", () => {
  it.each([
    ["2027-01-15T00:00:00Z", "2027-01-14T23:30:00Z", 0], // the last day, until midnight
    ["2027-01-15T00:00:00Z", "2027-01-13T00:10:00Z", 1],
    ["2027-01-15T00:00:00Z", "2027-01-01T09:00:00Z", 13],
    ["2027-07-14T23:00:00Z", "2027-07-13T23:30:00Z", 0], // summer time: the day began at 23:00 UTC
    ["2027-04-01T23:00:00Z", "2027-03-27T12:00:00Z", 5], // over the change of the clocks (28/03/2027)
    ["2027-01-15T00:00:00Z", "2027-02-01T12:00:00Z", 0],
  ])("open until %s, asked at %s", (ends, now, days) =>
    expect(demoDaysLeft(ends, new Date(now))).toBe(days),
  );
});
