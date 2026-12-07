import { describe, expect, it } from "vitest";
import { formatLate, lateBy, overdueLabel } from "./late-by";
import messages from "@/messages/en-GB.json";

const now = Date.parse("2026-12-07T12:00:00Z");
const ago = (ms: number) => new Date(now - ms).toISOString();
const H = 3_600_000;

describe("lateBy", () => {
  it("is null with no due time or when not yet due", () => {
    expect(lateBy(null, now)).toBeNull();
    expect(lateBy(new Date(now + H).toISOString(), now)).toBeNull();
    expect(lateBy(ago(0), now)).toBeNull();
  });
  it("says under an hour for less than 60 minutes", () => {
    expect(lateBy(ago(59 * 60_000), now)).toEqual({ unit: "underHour", n: 0 });
  });
  it("counts whole hours under 48 hours", () => {
    expect(lateBy(ago(H), now)).toEqual({ unit: "hours", n: 1 });
    expect(lateBy(ago(47.9 * H), now)).toEqual({ unit: "hours", n: 47 });
  });
  it("counts whole days from 48 hours", () => {
    expect(lateBy(ago(48 * H), now)).toEqual({ unit: "days", n: 2 });
    expect(lateBy(ago(80 * H), now)).toEqual({ unit: "days", n: 3 });
  });
});

describe("formatLate", () => {
  it("passes the unit and number to the message", () => {
    const t = (key: string, v: { n: number }) => `${key}:${v.n}`;
    expect(formatLate({ unit: "days", n: 3 }, t)).toBe("late.days:3");
    expect(formatLate({ unit: "underHour", n: 0 }, t)).toBe("late.underHour:0");
  });
});

describe("overdueLabel", () => {
  it("leads with the word Overdue, then how late", () => {
    const t = (key: string, v: Record<string, string | number>) =>
      key === "late.overdue"
        ? messages.common.late.overdue.replace("{late}", String(v.late))
        : `${v.n} h late`;
    expect(overdueLabel({ unit: "hours", n: 3 }, t)).toBe("Overdue · 3 h late");
  });
  it("the Action Centre escalation pill says Escalated in words", () => {
    expect(messages.actionCentre.escalated).toMatch(/^Escalated/);
  });
});
