import { describe, expect, it } from "vitest";
import type { ExternalRecord } from "@/core/integrations/types";
import { spaAppointments } from "@/core/integrations/fixtures/mock-data";
import { toImportRows } from "./import";

const rec = (data: ExternalRecord["data"], externalId = "EXT-1"): ExternalRecord => ({
  externalType: "spa_booking",
  externalId,
  entityType: "spa_appointment",
  data,
});

const base = {
  date: "2030-06-10",
  start: "10:00",
  duration_minutes: 60,
  treatment_code: "MASS60",
  status: "confirmed",
};

describe("toImportRows", () => {
  it("keeps only the allow-listed fields", () => {
    const [row] = toImportRows([
      rec({
        ...base,
        therapist_ref: "Sam Green",
        room_ref: "Room 1",
        notes: "XX-HEALTH-XX",
        email: "a@b.test",
      }),
    ]);
    expect(row).toEqual({
      externalId: "EXT-1",
      date: "2030-06-10",
      start: "10:00",
      minutes: 60,
      treatmentCode: "MASS60",
      status: "booked",
      therapistRef: "Sam Green",
      roomRef: "Room 1",
    });
    expect(JSON.stringify(row)).not.toContain("XX-HEALTH-XX");
    expect(Object.keys(row!)).not.toContain("notes");
  });

  it("leaves out optional references when they are missing or empty", () => {
    const [row] = toImportRows([rec({ ...base, room_ref: "  " })]);
    expect(row).not.toHaveProperty("roomRef");
    expect(row).not.toHaveProperty("therapistRef");
  });

  it("drops records with a length outside 5–480 minutes or a bad date or time", () => {
    const rows = toImportRows([
      rec({ ...base, duration_minutes: 4 }, "A"),
      rec({ ...base, duration_minutes: 481 }, "B"),
      rec({ ...base, date: "2030-02-30" }, "C"),
      rec({ ...base, date: "10/06/2030" }, "D"),
      rec({ ...base, start: "25:00" }, "E"),
      rec({ ...base }, "F"),
    ]);
    expect(rows.map((r) => r.externalId)).toEqual(["F"]);
  });

  it("maps statuses and drops unknown ones", () => {
    const rows = toImportRows([
      rec({ ...base, status: "confirmed" }, "A"),
      rec({ ...base, status: "Cancelled" }, "B"),
      rec({ ...base, status: "no-show" }, "C"),
      rec({ ...base, status: "arrived" }, "D"),
      rec({ ...base, status: "pending_payment" }, "E"),
    ]);
    expect(rows.map((r) => [r.externalId, r.status])).toEqual([
      ["A", "booked"],
      ["B", "cancelled"],
      ["C", "no_show"],
      ["D", "checked_in"],
    ]);
  });

  it("drops records of another kind", () => {
    expect(toImportRows([{ ...rec(base), externalType: "reservation" }])).toEqual([]);
  });

  it("reads the practice connector's records, extra fields dropped", () => {
    const rows = toImportRows(spaAppointments("2030-06-10"));
    expect(rows.length).toBeGreaterThanOrEqual(5);
    expect(rows.some((r) => r.therapistRef && r.roomRef)).toBe(true);
    expect(rows.some((r) => r.treatmentCode === "UNKNOWN_99")).toBe(true);
    expect(JSON.stringify(rows)).not.toMatch(/notes|XX-HEALTH-XX/);
  });
});
