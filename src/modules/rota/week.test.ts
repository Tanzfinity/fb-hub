import { describe, expect, it } from "vitest";
import { rangeDays } from "./week";

describe("rangeDays", () => {
  it("gives two weeks from the Monday", () => {
    const r = rangeDays("2026-12-09", "fortnight");
    expect(r.days).toHaveLength(14);
    expect(r.days[0]).toBe("2026-12-07");
    expect(r.days[13]).toBe("2026-12-20");
    expect(r.prev).toBe("2026-11-23");
    expect(r.next).toBe("2026-12-21");
  });
  it("gives the calendar month, across the year end and in a leap year", () => {
    const dec = rangeDays("2026-12-15", "month");
    expect(dec.days).toHaveLength(31);
    expect(dec.next).toBe("2027-01-01");
    expect(rangeDays("2028-02-10", "month").days).toHaveLength(29);
    expect(rangeDays("2027-01-31", "month").prev).toBe("2026-12-01");
  });
});
