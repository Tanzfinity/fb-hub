import { describe, expect, it } from "vitest";
import { easterSunday, standardBankHolidays } from "./bank-holidays";

const dates = (y: number, r: Parameters<typeof standardBankHolidays>[1]) =>
  standardBankHolidays(y, r).map((h) => h.date);

describe("bank holidays", () => {
  it("works out Easter Sunday", () => {
    expect(easterSunday(2026).toISOString().slice(0, 10)).toBe("2026-04-05");
    expect(easterSunday(2027).toISOString().slice(0, 10)).toBe("2027-03-28");
    expect(easterSunday(2024).toISOString().slice(0, 10)).toBe("2024-03-31");
  });

  it("gives the England and Wales dates for 2026, with Boxing Day moved to Monday", () => {
    expect(dates(2026, "england_wales")).toEqual([
      "2026-01-01",
      "2026-04-03",
      "2026-04-06",
      "2026-05-04",
      "2026-05-25",
      "2026-08-31",
      "2026-12-25",
      "2026-12-28",
    ]);
  });

  it("moves both Christmas days when they fall at the weekend", () => {
    // 2027: Christmas on Saturday, Boxing Day on Sunday.
    expect(dates(2027, "england_wales").slice(-2)).toEqual(["2027-12-27", "2027-12-28"]);
    // 2022: Christmas on Sunday; Boxing Day stays Monday and Christmas moves to Tuesday.
    const h = standardBankHolidays(2022, "england_wales");
    expect(h.find((x) => x.key === "boxing")?.date).toBe("2022-12-26");
    expect(h.find((x) => x.key === "christmas")?.date).toBe("2022-12-27");
  });

  it("uses Scotland's dates (2 January, first Monday in August, St Andrew's Day, no Easter Monday)", () => {
    const s = standardBankHolidays(2026, "scotland");
    expect(s.map((x) => x.key)).not.toContain("easterMonday");
    expect(s.find((x) => x.key === "newYear2")?.date).toBe("2026-01-02");
    expect(s.find((x) => x.key === "summer")?.date).toBe("2026-08-03");
    expect(s.find((x) => x.key === "stAndrew")?.date).toBe("2026-11-30");
    // 2022: 1 January was a Saturday and 2 January a Sunday.
    expect(dates(2022, "scotland").slice(0, 2)).toEqual(["2022-01-03", "2022-01-04"]);
  });

  it("adds St Patrick's Day and the Battle of the Boyne in Northern Ireland", () => {
    const n = standardBankHolidays(2026, "northern_ireland");
    expect(n.find((x) => x.key === "stPatrick")?.date).toBe("2026-03-17");
    // 12 July 2026 is a Sunday.
    expect(n.find((x) => x.key === "boyne")?.date).toBe("2026-07-13");
    expect(n).toHaveLength(10);
  });
});
