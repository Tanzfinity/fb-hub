import { describe, expect, it } from "vitest";
import { newestOf } from "./regular-costs";

const NOW = "2026-12-01";
const cost = (id: string, from: string, to: string | null, replaced_by: string | null = null) => ({
  id,
  from_month: from,
  to_month: to,
  replaced_by,
});

describe("newestOf", () => {
  const a = cost("a", "2026-01-01", "2026-05-01", "b");
  it("follows every change to the amount that counts now", () => {
    const c = cost("c", "2026-09-01", null);
    // b never counted, so no list shows it
    expect(newestOf([a, cost("b", "2026-06-01", "2026-05-01", "c"), c], a, NOW)).toEqual({
      cost: c,
    });
    const last = cost("b", "2026-06-01", NOW);
    expect(newestOf([a, last], a, NOW)).toEqual({ cost: last });
  });
  it("says when the newest has ended or never counted", () => {
    for (const b of [cost("b", "2026-06-01", "2026-11-01"), cost("b", "2027-02-01", "2027-01-01")])
      expect(newestOf([a, b], a, NOW)).toEqual({ gone: "ended" });
  });
  it("says when the newest is somewhere this person cannot see", () => {
    expect(newestOf([a], a, NOW)).toEqual({ gone: "elsewhere" });
  });
});
