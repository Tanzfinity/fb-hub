import { describe, expect, it } from "vitest";
import { bar3d } from "./bar3d";

describe("bar3d", () => {
  it("says which way a bar goes, and nothing for one that is not there", () => {
    expect(bar3d(5)).toBe("up");
    expect(bar3d(-5)).toBe("down");
    expect(bar3d(0)).toBeUndefined();
    expect(bar3d(null)).toBeUndefined();
    expect(bar3d(5, "row")).toBe("row");
    expect(bar3d(-5, "row")).toBe("row");
  });
});
