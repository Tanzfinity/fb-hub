import { describe, expect, it } from "vitest";
import { clashingShift } from "./swap-clash";

const s = (id: string, from: string, to: string) => ({
  id,
  starts_at: `2027-01-${from}:00Z`,
  ends_at: `2027-01-${to}:00Z`,
});

describe("a shift offered in a swap against the colleague's own shifts", () => {
  const offered = s("o", "05T09:00", "05T17:00");
  it("finds the one at the same time", () => {
    const own = [s("a", "04T09:00", "04T17:00"), s("b", "05T16:00", "05T23:00")];
    expect(clashingShift(offered, own)?.id).toBe("b");
  });
  it("does not count one that ends as the other starts, or itself", () => {
    expect(clashingShift(offered, [s("a", "05T17:00", "05T23:00"), offered])).toBeNull();
  });
});
