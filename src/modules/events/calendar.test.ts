import { describe, expect, it } from "vitest";
import {
  byDay,
  eventDays,
  londonDayStart,
  monthWeeks,
  onDays,
  parseCalendar,
  step,
  weekDays,
} from "./calendar";

const TODAY = "2026-12-25";
const ev = (starts_at: string, ends_at: string) => ({ starts_at, ends_at });

describe("parseCalendar", () => {
  it("opens this month for all rooms", () => {
    expect(parseCalendar({}, TODAY)).toEqual({ view: "month", date: TODAY, room: null });
  });
  it("reads the view, date and room", () => {
    const room = "7f1c2f0e-1f5b-4c55-9a53-3b8a53b1d001";
    expect(parseCalendar({ view: "week", date: "2027-03-14", room }, TODAY)).toEqual({
      view: "week",
      date: "2027-03-14",
      room,
    });
  });
  it.each(["2027-02-30", "2027-13-01", "abc", "0001-01-01", "9999-12-31"])(
    "ignores the wrong date %s",
    (date) => expect(parseCalendar({ date }, TODAY).date).toBe(TODAY),
  );
  it("ignores a wrong view, a wrong room and repeated values", () => {
    expect(parseCalendar({ view: "year", room: "x", date: ["2027-01-01"] }, TODAY)).toEqual({
      view: "month",
      date: TODAY,
      room: null,
    });
  });
});

describe("monthWeeks and weekDays", () => {
  it("starts weeks on Monday and covers the whole month", () => {
    const weeks = monthWeeks("2027-03-14");
    expect(weeks).toHaveLength(5);
    expect(weeks[0][0]).toBe("2027-03-01");
    expect(weeks[4][6]).toBe("2027-04-04");
  });
  it("shows six weeks when the month needs them", () => {
    const weeks = monthWeeks("2027-05-01");
    expect(weeks).toHaveLength(6);
    expect(weeks[0][0]).toBe("2027-04-26");
  });
  it("shows each clock-change day once", () => {
    for (const month of ["2027-03-01", "2027-10-01"]) {
      const days = monthWeeks(month).flat();
      expect(new Set(days).size).toBe(days.length);
    }
  });
  it("gives Monday to Sunday, also for a Sunday", () => {
    expect(weekDays("2027-03-28")).toEqual([
      "2027-03-22",
      "2027-03-23",
      "2027-03-24",
      "2027-03-25",
      "2027-03-26",
      "2027-03-27",
      "2027-03-28",
    ]);
  });
});

describe("step", () => {
  it("moves by month without skipping a short one", () => {
    expect(step("month", "2027-01-31", 1)).toBe("2027-02-01");
    expect(step("month", "2027-01-31", -1)).toBe("2026-12-01");
  });
  it("moves by week", () => {
    expect(step("week", "2027-03-24", 1)).toBe("2027-03-31");
  });
});

describe("eventDays", () => {
  it("keeps a party that ends after midnight on its own day", () => {
    expect(eventDays(ev("2027-03-13T19:00:00Z", "2027-03-14T01:00:00Z"))).toEqual(["2027-03-13"]);
  });
  it("shows a conference on each of its days", () => {
    expect(eventDays(ev("2027-03-09T09:00:00Z", "2027-03-11T17:00:00Z"))).toEqual([
      "2027-03-09",
      "2027-03-10",
      "2027-03-11",
    ]);
  });
  it("uses London days in summer time", () => {
    expect(eventDays(ev("2027-06-30T23:30:00Z", "2027-07-01T10:00:00Z"))).toEqual(["2027-07-01"]);
  });
  it("keeps an event held entirely in the small hours", () => {
    expect(eventDays(ev("2027-03-14T01:00:00Z", "2027-03-14T04:00:00Z"))).toEqual(["2027-03-14"]);
  });
  it("works over both clock changes", () => {
    expect(eventDays(ev("2027-03-27T20:00:00Z", "2027-03-28T10:00:00Z"))).toEqual([
      "2027-03-27",
      "2027-03-28",
    ]);
    expect(eventDays(ev("2027-10-30T18:00:00Z", "2027-10-31T01:30:00Z"))).toEqual(["2027-10-30"]);
  });
});

describe("byDay", () => {
  it("lists events under each day, earliest first", () => {
    const a = ev("2027-03-09T18:00:00Z", "2027-03-09T22:00:00Z");
    const b = ev("2027-03-08T09:00:00Z", "2027-03-09T17:00:00Z");
    const map = byDay([a, b]);
    expect(map.get("2027-03-08")).toEqual([b]);
    expect(map.get("2027-03-09")).toEqual([b, a]);
  });
});

describe("onDays", () => {
  it("drops last week's party that ended after midnight on Monday", () => {
    const party = ev("2027-03-14T19:00:00Z", "2027-03-15T01:00:00Z");
    const lunch = ev("2027-03-15T12:00:00Z", "2027-03-15T15:00:00Z");
    expect(onDays([party, lunch], weekDays("2027-03-15"))).toEqual([lunch]);
    expect(onDays([party, lunch], weekDays("2027-03-14"))).toEqual([party]);
  });
});

describe("londonDayStart", () => {
  it("is midnight in London, in winter and summer", () => {
    expect(londonDayStart("2027-01-10")).toBe("2027-01-10T00:00:00.000Z");
    expect(londonDayStart("2027-07-10")).toBe("2027-07-09T23:00:00.000Z");
  });
});
