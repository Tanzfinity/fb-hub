import { describe, expect, it } from "vitest";
import { CHECKIN_DAYS, checkinDue, isNewStarter, nextCheckin, signsByPerson } from "./new-starters";

describe("checkinDue", () => {
  it("adds the day number to the start date", () => {
    expect(checkinDue("2026-12-01", 7)).toBe("2026-12-08");
    expect(checkinDue("2026-12-01", 90)).toBe("2027-03-01");
  });
});

describe("isNewStarter", () => {
  it("is true from the start date to day 90 and false outside", () => {
    expect(isNewStarter("2026-12-01", "2026-12-01")).toBe(true);
    expect(isNewStarter("2026-12-01", "2027-03-01")).toBe(true);
    expect(isNewStarter("2026-12-01", "2027-03-02")).toBe(false);
    expect(isNewStarter("2026-12-10", "2026-12-01")).toBe(false);
  });
  it("is false with no start date", () => {
    expect(isNewStarter(null, "2026-12-01")).toBe(false);
  });
});

describe("nextCheckin", () => {
  it("gives the first check-in not done, with days overdue", () => {
    expect(nextCheckin("2026-11-01", [7], "2026-12-10")).toEqual({
      day: 30,
      dueOn: "2026-12-01",
      overdueDays: 9,
    });
  });
  it("shows a future check-in with no days overdue", () => {
    expect(nextCheckin("2026-12-01", [], "2026-12-03")).toEqual({
      day: 7,
      dueOn: "2026-12-08",
      overdueDays: 0,
    });
  });
  it("is null when every check-in is done", () => {
    expect(nextCheckin("2026-12-01", [...CHECKIN_DAYS], "2026-12-03")).toBeNull();
  });
});

describe("signsByPerson", () => {
  it("groups known signs per person in a fixed order and drops unknown ones", () => {
    const map = signsByPerson([
      { membership_id: "a", sign: "sickness", n: 2 },
      { membership_id: "a", sign: "late", n: 3 },
      { membership_id: "a", sign: "something_else", n: 1 },
      { membership_id: "b", sign: "missed", n: 1 },
    ]);
    expect(map.get("a")).toEqual([
      { sign: "late", n: 3 },
      { sign: "sickness", n: 2 },
    ]);
    expect(map.get("b")).toEqual([{ sign: "missed", n: 1 }]);
    expect(map.get("c")).toBeUndefined();
  });
});
