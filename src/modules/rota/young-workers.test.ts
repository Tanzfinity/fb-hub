import { describe, expect, it } from "vitest";
import type { WtShift } from "./working-time";
import { bandOn, youngWorkerWarnings, type YoungBand } from "./young-workers";

// Week of Monday 14/12/2026 (GMT, so London time = UTC).
const week = { weekStartIso: "2026-12-14T00:00:00Z", weekEndIso: "2026-12-21T00:00:00Z" };
const u18: YoungBand[] = [
  { membershipId: "p1", band: "u18", fromDate: "2026-12-14", toDate: "2026-12-20" },
];
let n = 0;
/** day 0 = Monday 14/12/2026; a finish before the start ends the next day. */
const shift = (day: number, from: string, to: string, breakMinutes = 30): WtShift => {
  const d = `2026-12-${String(14 + day).padStart(2, "0")}`;
  const end =
    to < from ? `2026-12-${String(15 + day).padStart(2, "0")}T${to}:00Z` : `${d}T${to}:00Z`;
  return {
    id: `s${n++}`,
    membershipId: "p1",
    startsAt: `${d}T${from}:00Z`,
    endsAt: end,
    breakMinutes,
  };
};
const run = (shifts: WtShift[], bands = u18) => youngWorkerWarnings({ ...week, shifts, bands });
const kinds = (w: ReturnType<typeof run>) => w.map((x) => x.kind).sort();

describe("young-worker checks", () => {
  it("9 h on one date", () => {
    const s = shift(0, "09:00", "18:30");
    expect(run([s])).toEqual([
      expect.objectContaining({ kind: "young_daily_hours", shiftId: s.id, value: 9 }),
    ]);
  });
  it("split 4 h + 4.5 h on one date", () => {
    const a = shift(1, "10:00", "14:00", 0);
    const b = shift(1, "17:00", "21:30", 0);
    expect(run([a, b])).toEqual([
      expect.objectContaining({ kind: "young_daily_hours", shiftId: b.id, value: 8.5 }),
    ]);
  });
  it("split-shift gap is not young rest", () => {
    const w = run([shift(1, "10:00", "14:00", 0), shift(1, "17:00", "21:00", 0)]);
    expect(kinds(w)).not.toContain("young_rest_between");
  });
  it("41 h in the week", () => {
    const shifts = [0, 1, 2, 3, 4, 5].map((d) => shift(d, "09:00", "16:30")); // 6 × 7 h = 42 h
    expect(run(shifts)).toContainEqual(
      expect.objectContaining({ kind: "young_weekly_hours", value: 42 }),
    );
  });
  it("11 h between days", () => {
    const next = shift(1, "07:00", "14:00");
    expect(run([shift(0, "12:00", "20:00"), next])).toContainEqual(
      expect.objectContaining({ kind: "young_rest_between", shiftId: next.id, value: 11 }),
    );
  });
  it("weekly rest 40 h", () => {
    const shifts = [0, 1, 2, 3, 4].map((d) => shift(d, "09:00", "16:00"));
    shifts.push(shift(5, "06:00", "08:00", 0)); // Saturday 08:00 → Monday 00:00 = 40 h
    const w = run(shifts).filter((x) => x.kind === "young_weekly_rest");
    expect(w).toEqual([expect.objectContaining({ value: 40 })]);
    expect(w[0].detail).toBeUndefined();
  });
  it("weekly rest 30 h", () => {
    const shifts = [0, 1, 2, 3, 4].map((d) => shift(d, "09:00", "16:00"));
    shifts.push(shift(5, "06:00", "18:00")); // Saturday 18:00 → Monday 00:00 = 30 h
    expect(run(shifts).filter((x) => x.kind === "young_weekly_rest")).toEqual([
      expect.objectContaining({ value: 30, detail: "reduced" }),
    ]);
  });
  it("5 h shift with 20 min break", () => {
    const s = shift(2, "10:00", "15:00", 20);
    expect(run([s])).toEqual([
      expect.objectContaining({ kind: "young_break", shiftId: s.id, value: 20 }),
    ]);
  });
  it("shift 23:00–01:00", () => {
    expect(kinds(run([shift(2, "23:00", "01:00", 0)]))).toEqual([
      "young_night_core",
      "young_night_edge",
    ]);
  });
  it("shift 05:00–09:00", () => {
    expect(kinds(run([shift(2, "05:00", "09:00", 0)]))).toEqual(["young_night_edge"]);
  });
  it("under 16 any shift", () => {
    const bands: YoungBand[] = [{ ...u18[0], band: "u16" }];
    expect(kinds(run([shift(2, "10:00", "14:00", 0)], bands))).toEqual(["under_16"]);
  });
  it("no band", () => {
    expect(run([shift(0, "23:00", "10:00", 0)], [])).toEqual([]);
  });
  it("birthday mid-week", () => {
    // Under 18 until Wednesday 16/12; 18 from Thursday 17/12.
    const bands: YoungBand[] = [{ ...u18[0], toDate: "2026-12-16" }];
    const mon = shift(0, "09:00", "18:30");
    const thu = shift(3, "09:00", "18:30");
    const w = run([mon, thu], bands).filter((x) => x.kind === "young_daily_hours");
    expect(w).toEqual([expect.objectContaining({ shiftId: mon.id })]);
  });
  it("bandOn finds the band for a date", () => {
    expect(bandOn(u18, "p1", "2026-12-15")).toBe("u18");
    expect(bandOn(u18, "p1", "2026-12-21")).toBeNull();
    expect(bandOn(u18, "p2", "2026-12-15")).toBeNull();
  });
});
