import { describe, expect, it } from "vitest";
import { myWeek, teamToday } from "./team-today";

const TODAY = "2026-12-10"; // Thursday
const s = (
  id: string,
  membership_id: string | null,
  starts_at: string,
  ends_at: string,
  extra: Partial<{ location_id: string; role_label: string | null; break_minutes: number }> = {},
) => ({ id, membership_id, starts_at, ends_at, location_id: "L1", role_label: null, ...extra });

describe("teamToday (who's on today)", () => {
  it("everyone working today at this property, earliest first, me marked", () => {
    const rows = teamToday(
      [
        s("b", "m2", "2026-12-10T17:00:00Z", "2026-12-10T23:00:00Z", { role_label: "Bar" }),
        s("a", "me", "2026-12-10T09:00:00Z", "2026-12-10T17:00:00Z"),
        s("night", "m3", "2026-12-09T22:00:00Z", "2026-12-10T06:00:00Z"),
        s("tomorrow", "m4", "2026-12-11T09:00:00Z", "2026-12-11T17:00:00Z"),
        s("elsewhere", "m5", "2026-12-10T09:00:00Z", "2026-12-10T17:00:00Z", { location_id: "L2" }),
        s("open", null, "2026-12-10T09:00:00Z", "2026-12-10T17:00:00Z"),
      ],
      { today: TODAY, me: "me", locationId: "L1" },
    );
    expect(rows.map((r) => [r.id, r.isMe])).toEqual([
      ["night", false],
      ["a", true],
      ["b", false],
    ]);
    expect(rows[2].role_label).toBe("Bar");
  });

  it("every property when none is chosen", () => {
    const rows = teamToday(
      [s("x", "m5", "2026-12-10T09:00:00Z", "2026-12-10T17:00:00Z", { location_id: "L2" })],
      { today: TODAY, me: "me", locationId: null },
    );
    expect(rows).toHaveLength(1);
  });
});

describe("myWeek (day strip)", () => {
  it("Monday to Sunday with my shifts, today marked, and paid hours", () => {
    const w = myWeek(
      [
        s("a", "me", "2026-12-08T09:00:00Z", "2026-12-08T17:00:00Z", { break_minutes: 30 }),
        s("b", "me", "2026-12-10T17:00:00Z", "2026-12-10T23:00:00Z", { break_minutes: 0 }),
        s("next", "me", "2026-12-15T09:00:00Z", "2026-12-15T17:00:00Z"),
      ],
      TODAY,
    );
    expect(w.days.map((d) => d.date)).toEqual([
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
      "2026-12-13",
    ]);
    expect(w.days[1].shifts.map((x) => x.id)).toEqual(["a"]);
    expect(w.days[3]).toMatchObject({ isToday: true });
    expect(w.days[3].shifts.map((x) => x.id)).toEqual(["b"]);
    expect(w.hours).toBe(13.5);
  });
});
