import { describe, expect, it } from "vitest";
import { shiftCounts } from "../_dashboard/shape";
import { onShiftLines } from "./on-shift";

const shift = (id: string, who: string | null, from: string, to: string, role = "Chef") => ({
  id,
  membership_id: who,
  location_id: "l",
  starts_at: `2026-12-23T${from}:00Z`,
  ends_at: `2026-12-23T${to}:00Z`,
  role_label: role,
});
const entry = (id: string, shift_id: string, who: string, out: string | null) => ({
  id,
  shift_id,
  membership_id: who,
  clock_in_at: "2026-12-23T08:00:00Z",
  clock_out_at: out,
});
const data = {
  now: "2026-12-23T18:00:00Z",
  timeOn: true,
  shifts: [
    shift("s1", "a", "16:00", "21:00"),
    shift("s2", "b", "14:00", "22:00", "Bartender"),
    shift("s3", "c", "08:00", "16:00"),
    shift("s4", "d", "19:00", "23:00"),
    shift("s5", null, "15:00", "23:00"),
    shift("s6", "e", "15:00", "23:00"),
  ],
  entries: [
    entry("e1", "s1", "a", null),
    entry("e2", "s2", "b", null),
    entry("e3", "s3", "c", "2026-12-23T16:00:00Z"),
  ],
  openBreaks: new Set(["e2"]),
  onLeave: new Set(["e"]),
} as never;

describe("who is on shift", () => {
  const lines = onShiftLines(data);

  it("lists people here now by start time, on a break included, with job and times", () => {
    expect(lines.now.map((l) => [l.membershipId, l.role, l.times])).toEqual([
      ["b", "Bartender", "14:00–22:00"],
      ["a", "Chef", "16:00–21:00"],
    ]);
  });

  it("lists who has finished, and nobody who is later, on leave or an open shift", () => {
    expect(lines.finished.map((l) => l.membershipId)).toEqual(["c"]);
  });

  it("agrees with the On shift now figure", () => {
    const d = data as Parameters<typeof onShiftLines>[0];
    expect(lines.now).toHaveLength(
      shiftCounts(d.shifts, d.entries, d.now, d.timeOn, {
        onLeave: d.onLeave,
        openBreaks: d.openBreaks,
      }).onShiftNow,
    );
  });
});
