import { describe, expect, it } from "vitest";
import { resolvePerformancePeriod, stepPeriod } from "./periods";

const range = (p: { from: string; to: string } | null) => (p ? `${p.from}..${p.to}` : null);

describe("performance summary periods", () => {
  const today = "2026-12-19"; // Saturday

  it("defaults to the last complete ISO week, with the week before and the same week last year", () => {
    const r = resolvePerformancePeriod({ today });
    expect(r.current).toMatchObject({ kind: "week", isoWeek: 50, isoYear: 2026, soFar: false });
    expect(range(r.current)).toBe("2026-12-07..2026-12-13");
    expect(range(r.previous)).toBe("2026-11-30..2026-12-06");
    expect(range(r.lastYear)).toBe("2025-12-08..2025-12-14");
    expect(r.canGoForward).toBe(false);
  });

  it("defaults to the last complete month and year", () => {
    const m = resolvePerformancePeriod({ kind: "month", today });
    expect(range(m.current)).toBe("2026-11-01..2026-11-30");
    expect(range(m.previous)).toBe("2026-10-01..2026-10-31");
    expect(range(m.lastYear)).toBe("2025-11-01..2025-11-30");
    const y = resolvePerformancePeriod({ kind: "year", today });
    expect(range(y.current)).toBe("2025-01-01..2025-12-31");
    expect(range(y.previous)).toBe("2024-01-01..2024-12-31");
    expect(y.lastYear).toBeNull();
  });

  it("compares the same number of days when showing the period so far", () => {
    const w = resolvePerformancePeriod({ kind: "week", soFar: true, today });
    expect(w.current.soFar).toBe(true);
    expect(range(w.current)).toBe("2026-12-14..2026-12-18");
    expect(range(w.previous)).toBe("2026-12-07..2026-12-11");
    expect(range(w.lastYear)).toBe("2025-12-15..2025-12-19");
    const m = resolvePerformancePeriod({ kind: "month", soFar: true, today: "2026-03-31" });
    expect(range(m.current)).toBe("2026-03-01..2026-03-30");
    expect(range(m.previous)).toBe("2026-02-01..2026-02-28");
    const y = resolvePerformancePeriod({ kind: "year", soFar: true, today });
    expect(range(y.current)).toBe("2026-01-01..2026-12-18");
    expect(range(y.previous)).toBe("2025-01-01..2025-12-18");
    expect(y.lastYear).toBeNull();
  });

  it("falls back to the last complete period when nothing has happened yet this period", () => {
    const w = resolvePerformancePeriod({ kind: "week", soFar: true, today: "2026-12-14" });
    expect(w.current.soFar).toBe(false);
    expect(range(w.current)).toBe("2026-12-07..2026-12-13");
  });

  it("handles the turn of the year and 53-week years", () => {
    const w1 = resolvePerformancePeriod({ kind: "week", start: "2027-01-06", today: "2027-02-01" });
    expect(w1.current).toMatchObject({ isoWeek: 1, isoYear: 2027, from: "2027-01-04" });
    expect(range(w1.previous)).toBe("2026-12-28..2027-01-03");
    const w53 = resolvePerformancePeriod({
      kind: "week",
      start: "2026-12-28",
      today: "2027-02-01",
    });
    expect(w53.current).toMatchObject({ isoWeek: 53, isoYear: 2026 });
    expect(range(w53.lastYear)).toBe("2025-12-22..2025-12-28");
  });

  it("starts the period that contains the chosen date, but never after the last complete one", () => {
    const m = resolvePerformancePeriod({ kind: "month", start: "2026-06-17", today });
    expect(range(m.current)).toBe("2026-06-01..2026-06-30");
    expect(m.canGoForward).toBe(true);
    const late = resolvePerformancePeriod({ kind: "month", start: "2027-05-01", today });
    expect(range(late.current)).toBe("2026-11-01..2026-11-30");
    const bad = resolvePerformancePeriod({ kind: "fortnight", start: "nonsense", today });
    expect(range(bad.current)).toBe("2026-12-07..2026-12-13");
  });

  it("steps back and forward one period", () => {
    const { current } = resolvePerformancePeriod({ kind: "week", today });
    expect(stepPeriod(current, -1)).toBe("2026-11-30");
    expect(stepPeriod(current, 1)).toBe("2026-12-14");
    const { current: m } = resolvePerformancePeriod({ kind: "month", start: "2026-01-10", today });
    expect(stepPeriod(m, -1)).toBe("2025-12-01");
  });
});
