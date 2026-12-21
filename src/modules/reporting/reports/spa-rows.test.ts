import { describe, expect, it } from "vitest";
import {
  SPA_REPORT_SELECT,
  spaSummaryFigures,
  spaTallies,
  spaTotals,
  type SpaReportAppt,
  type SpaSummary,
} from "./spa-rows";

const appt = (o: Partial<SpaReportAppt>): SpaReportAppt => ({
  id: Math.random().toString(36),
  location_id: "l1",
  therapist_id: "t1",
  room_id: "r1",
  status: "completed",
  starts_at: "2026-12-01T10:00:00Z",
  ends_at: "2026-12-01T11:00:00Z",
  ...o,
});

describe("spa report rows", () => {
  it("reads no guest, stay or consultation field", () => {
    const cols = SPA_REPORT_SELECT.split(",").map((c) => c.trim());
    expect(cols).toEqual([
      "id",
      "location_id",
      "therapist_id",
      "room_id",
      "status",
      "starts_at",
      "ends_at",
    ]);
    expect(SPA_REPORT_SELECT).not.toMatch(/guest|stay|consult|answer|note|decision/i);
  });

  it("counts by status and books hours for everything but cancellations", () => {
    const rows = [
      appt({}),
      appt({ status: "booked" }),
      appt({ status: "cancelled" }),
      appt({ status: "no_show", ends_at: "2026-12-01T10:30:00Z" }),
    ];
    expect(spaTotals(rows)).toEqual({
      booked: 4,
      completed: 1,
      cancelled: 1,
      noShow: 1,
      minutes: 150,
    });
  });

  it("groups by therapist or room, with unassigned imports under null, busiest first", () => {
    const rows = [
      appt({ therapist_id: "t1" }),
      appt({ therapist_id: "t2" }),
      appt({ therapist_id: "t2", room_id: "r2" }),
      appt({ therapist_id: null, room_id: null }),
    ];
    expect(spaTallies(rows, "therapist_id").map((t) => [t.key, t.booked, t.minutes])).toEqual([
      ["t2", 2, 120],
      ["t1", 1, 60],
      [null, 1, 60],
    ]);
    expect(spaTallies(rows, "room_id").map((t) => [t.key, t.booked])).toEqual([
      ["r1", 2],
      ["r2", 1],
      [null, 1],
    ]);
  });

  it("returns no figure that carries a guest name", () => {
    const rows = [appt({}), { ...appt({}), guest_name: "XX-GUEST-XX" } as SpaReportAppt];
    expect(JSON.stringify([spaTotals(rows), spaTallies(rows, "room_id")])).not.toContain(
      "XX-GUEST-XX",
    );
  });
});

describe("spa summary figures", () => {
  const summary: SpaSummary = {
    revenue_gross_pence: 9000,
    revenue_net_pence: 7500,
    booked_minutes: 120,
    room_utilisation_pct: null,
    therapist_utilisation_pct: 25,
    therapist_basis: "shifts",
    revenue_per_treatment_hour_pence: 4500,
    no_show_rate_pct: 12.5,
    cancellation_rate_pct: 0,
    waitlist_not_booked: 2,
    to_post_count: 1,
  };

  it("adds revenue and utilisation rows without guest fields", () => {
    const rows = spaSummaryFigures(summary);
    expect(rows.map((r) => r.key)).toEqual([
      "revenueGross",
      "revenueNet",
      "revenuePerHour",
      "roomUse",
      "therapistUse",
      "noShowRate",
      "cancelRate",
      "waitlist",
      "toPost",
    ]);
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(by.revenueGross.value).toBe("£90.00");
    expect(by.revenueNet.value).toBe("£75.00");
    expect(by.revenuePerHour.value).toBe("£45.00");
    expect(by.roomUse.value).toBe("—");
    expect(by.therapistUse.value).toBe("25%");
    expect(by.therapistUse.basis).toBe("shifts");
    expect(by.noShowRate).toMatchObject({ value: "12.5%", problem: true });
    expect(by.toPost).toMatchObject({ value: "1", problem: true });
    expect(JSON.stringify(rows)).not.toMatch(/guest|stay|consult|email|phone/i);
  });
});
