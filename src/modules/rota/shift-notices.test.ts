import { describe, expect, it } from "vitest";

import { LATE_ALERT_MINUTES, REMINDER_HOURS, parseShiftNoticeSettings } from "./shift-notices";

describe("shift notice settings", () => {
  it("offers exactly the values the database allows", () => {
    expect(REMINDER_HOURS).toEqual([0, 1, 2, 4, 12]);
    expect(LATE_ALERT_MINUTES).toEqual([0, 10, 15, 30]);
  });

  it("accepts allowed values from a form", () => {
    expect(parseShiftNoticeSettings({ reminderHours: "12", lateAlertMinutes: "0" })).toEqual({
      reminderHours: 12,
      lateAlertMinutes: 0,
    });
  });

  it("falls back to the defaults (2 hours, 15 minutes) when the fields are missing", () => {
    expect(parseShiftNoticeSettings({ reminderHours: null, lateAlertMinutes: null })).toEqual({
      reminderHours: 2,
      lateAlertMinutes: 15,
    });
  });

  it("rejects values outside the lists", () => {
    expect(parseShiftNoticeSettings({ reminderHours: "3", lateAlertMinutes: "15" })).toBeNull();
    expect(parseShiftNoticeSettings({ reminderHours: "2", lateAlertMinutes: "45" })).toBeNull();
    expect(parseShiftNoticeSettings({ reminderHours: "-1", lateAlertMinutes: "15" })).toBeNull();
    expect(parseShiftNoticeSettings({ reminderHours: "two", lateAlertMinutes: "15" })).toBeNull();
  });
});
