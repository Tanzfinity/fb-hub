import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import {
  approvedAs,
  figures,
  payRange,
  READY_QUESTIONS,
  readPounds,
  touchesProtected,
  type BoardApplicant,
  type Vacancy,
} from "./shared";

describe("questions about protected matters", () => {
  it("are noticed", () => {
    for (const q of [
      "How old are you?",
      "What is your date of birth?",
      "Do you have any health conditions?",
      "Are you disabled?",
      "Are you pregnant?",
      "Do you have children?",
      "Are you married?",
      "What is your religion?",
      "Where do you come from?",
      "What is your native language?",
      "Are you a trade union member?",
      "Have you had much sickness?",
    ])
      expect(touchesProtected(q), q).toBe(true);
  });
  it("are not among the ready-made ones, and an ordinary question is left alone", () => {
    const ready = messages.hr.hiring.page.ready as Record<string, string>;
    expect(Object.keys(ready).sort()).toEqual([...READY_QUESTIONS].sort());
    for (const q of [
      ...Object.values(ready),
      "Can you work evenings and weekends?",
      "Which section of the kitchen do you know best?",
      "Do you have a driving licence?",
    ])
      expect(touchesProtected(q), q).toBe(false);
  });
});

describe("pay", () => {
  it("is read in pounds and shown as a range", () => {
    expect(readPounds("14.20")).toBe(1420);
    expect(readPounds("£30,000")).toBe(3000000);
    expect(readPounds("")).toBeNull();
    for (const wrong of ["abc", "-1", "0", "1.234", "14 to 16"])
      expect(readPounds(wrong)).toBeUndefined();
    expect(payRange({ pay_from_pence: 1420, pay_to_pence: 1650, pay_per: "hour" })).toBe(
      "£14.20 to £16.50",
    );
    expect(payRange({ pay_from_pence: 1420, pay_to_pence: null, pay_per: "hour" })).toBe("£14.20");
    expect(payRange({ pay_from_pence: null, pay_to_pence: null, pay_per: null })).toBeNull();
  });
});

describe("figures", () => {
  const v = (id: string, state: string) => ({ id, state }) as Vacancy;
  const a = (vacancy_id: string, stage: string, more = {}) =>
    ({ vacancy_id, stage, interview: null, offer_on: null, ...more }) as BoardApplicant;
  it("count open vacancies, their applicants, this week's interviews and open offers", () => {
    const f = figures(
      [v("1", "open"), v("2", "asked"), v("3", "closed")],
      [
        a("1", "new"),
        a("1", "interview", { interview: { on: "2026-12-30" } }),
        a("1", "interview", { interview: { on: "2027-01-05" } }),
        a("1", "interview", { interview: { on: "2026-12-28" } }),
        a("1", "offer", { offer_on: "2026-12-23" }),
        a("3", "not_this_time"),
      ],
      "2026-12-29",
    );
    expect(f).toEqual({
      open: 1,
      waiting: 1,
      applicants: 5,
      interviews: 1,
      interviewDays: ["2026-12-30"],
      offers: 1,
      offerDays: ["2026-12-23"],
    });
  });
});

describe("approvedAs", () => {
  const hour = { from: 1420, to: 1650, per: "hour" as const };
  it("compares an hour with a year over the hours a week and 52 weeks", () => {
    expect(approvedAs(hour, 40, "year")).toBe(3_432_000);
    expect(approvedAs({ from: 3_432_000, to: null, per: "year" }, 40, "hour")).toBe(1650);
  });
  it("says nothing for the same unit, without clear hours, or without approved pay", () => {
    expect(approvedAs(hour, 40, "hour")).toBeNull();
    expect(approvedAs(hour, null, "year")).toBeNull();
    expect(approvedAs(null, 40, "year")).toBeNull();
  });
});
