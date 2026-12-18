import { describe, expect, it } from "vitest";
import {
  DEFAULT_WINDOW_HOURS,
  WINDOW_OPTIONS,
  isShort,
  parseWindow,
  splitNotice,
  summariseNotices,
} from "./notice";

describe("splitNotice", () => {
  it("splits minutes into whole days and hours", () => {
    expect(splitNotice(2 * 1440 + 5 * 60 + 30)).toEqual({ days: 2, hours: 5, late: false });
  });
  it("shows under an hour as 0 hours", () => {
    expect(splitNotice(40)).toEqual({ days: 0, hours: 0, late: false });
  });
  it("marks notice given after the shift started as late", () => {
    expect(splitNotice(-90)).toEqual({ days: 0, hours: 0, late: true });
  });
});

describe("isShort", () => {
  it("is short when the notice is less than the window", () => {
    expect(isShort(167 * 60, 168)).toBe(true);
  });
  it("is not short at exactly the window", () => {
    expect(isShort(168 * 60, 168)).toBe(false);
  });
  it("treats late notice as short", () => {
    expect(isShort(-5, 1)).toBe(true);
  });
});

describe("parseWindow", () => {
  it("accepts the listed options", () => {
    for (const h of WINDOW_OPTIONS) expect(parseWindow(String(h))).toBe(h);
  });
  it("rejects anything outside 1 hour to 8 weeks or not whole", () => {
    expect(parseWindow("0")).toBeNull();
    expect(parseWindow("1345")).toBeNull();
    expect(parseWindow("7.5")).toBeNull();
    expect(parseWindow("")).toBeNull();
    expect(parseWindow(null)).toBeNull();
  });
  it("defaults to 7 days", () => {
    expect(DEFAULT_WINDOW_HOURS).toBe(168);
    expect(WINDOW_OPTIONS).toContain(DEFAULT_WINDOW_HOURS);
  });
});

describe("summariseNotices", () => {
  it("counts all notices, short ones and the people with a short one", () => {
    const rows = [
      { membership_id: "a", notice_minutes: 60 },
      { membership_id: "a", notice_minutes: 30 },
      { membership_id: "b", notice_minutes: 10_000 },
      { membership_id: "c", notice_minutes: -20 },
    ];
    expect(summariseNotices(rows, 24)).toEqual({ total: 4, short: 3, peopleShort: 2 });
  });
  it("is all zero with no rows", () => {
    expect(summariseNotices([], 168)).toEqual({ total: 0, short: 0, peopleShort: 0 });
  });
});
