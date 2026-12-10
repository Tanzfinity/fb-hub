import { describe, expect, it } from "vitest";
import { upcomingBirthdays, withNames } from "./birthdays";

describe("upcomingBirthdays", () => {
  it("lists the next fortnight across the year end, soonest first", () => {
    const rows = [
      { id: "a", birth_day: 2, birth_month: 1 },
      { id: "b", birth_day: 24, birth_month: 12 },
      { id: "c", birth_day: 1, birth_month: 12 },
      { id: "d", birth_day: 20, birth_month: 12 },
    ];
    expect(upcomingBirthdays(rows, "2026-12-20", 14).map((r) => [r.id, r.on])).toEqual([
      ["d", "2026-12-20"],
      ["b", "2026-12-24"],
      ["a", "2027-01-02"],
    ]);
  });
  it("shows 29 February on 28 February outside leap years", () => {
    expect(upcomingBirthdays([{ birth_day: 29, birth_month: 2 }], "2027-02-20", 14)[0].on).toBe(
      "2027-02-28",
    );
  });
});

describe("withNames", () => {
  it("keeps only people the caller can name, with their names", () => {
    const names = new Map([["m1", "Ryan Murphy"]]);
    expect(
      withNames(
        [
          { membership_id: "m1", on: "2026-12-10" },
          { membership_id: "m2", on: "2026-12-10" },
        ],
        names,
      ),
    ).toEqual([{ membership_id: "m1", on: "2026-12-10", name: "Ryan Murphy" }]);
  });
});
