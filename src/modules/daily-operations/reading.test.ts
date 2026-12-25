import { describe, expect, it } from "vitest";
import { parseReading } from "./reading";

describe("a typed reading", () => {
  it("reads a number with a point, a comma, a minus or a degree sign", () => {
    expect(["4", " 4.5 ", "4,5", "-18", "−18", "3.2°C", "3 °"].map(parseReading)).toEqual([
      4, 4.5, 4.5, -18, -18, 3.2, 3,
    ]);
  });
  it("answers null for anything else, so the page can say so", () => {
    expect(["", "  ", "abc", "4..5", "1e9", "4 5", "--4"].map(parseReading)).toEqual(
      Array(7).fill(null),
    );
  });
});
