import { describe, expect, it } from "vitest";

import { nextTabIndex } from "./tab-keys";

describe("nextTabIndex", () => {
  it.each([
    [0, "ArrowRight", 5, 1],
    [4, "ArrowRight", 5, 0],
    [0, "ArrowLeft", 5, 4],
    [3, "Home", 5, 0],
    [1, "End", 5, 4],
    [2, "Enter", 5, null],
  ])("nextTabIndex(%i, %s, %i) = %s", (c, k, n, want) => {
    expect(nextTabIndex(c, k, n)).toBe(want);
  });
});
