import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_HEADER_BACKGROUND,
  HEADER_BACKGROUNDS,
  headerBackgroundCookie,
  headerBackgroundSrc,
  parseHeaderBackground,
} from "./header-backgrounds";

describe("header backgrounds", () => {
  it("offers the nine approved designs, Aurora first and as the default", () => {
    expect(HEADER_BACKGROUNDS).toEqual([
      "aurora",
      "tide",
      "skyline",
      "coast",
      "alpine",
      "botanical",
      "contour",
      "geometric",
      "classic",
    ]);
    expect(DEFAULT_HEADER_BACKGROUND).toBe("aurora");
  });

  it("falls back to the default for a missing or unknown value", () => {
    expect(parseHeaderBackground(undefined)).toBe("aurora");
    expect(parseHeaderBackground("")).toBe("aurora");
    expect(parseHeaderBackground("../../etc")).toBe("aurora");
    expect(parseHeaderBackground("SKYLINE")).toBe("aurora");
    expect(parseHeaderBackground("skyline")).toBe("skyline");
  });

  it("points at our own drawn files, which exist for both shapes", () => {
    expect(headerBackgroundSrc("tide", "wide")).toBe("/backgrounds/tide-wide.svg");
    expect(headerBackgroundSrc("tide", "phone")).toBe("/backgrounds/tide-phone.svg");
    for (const id of HEADER_BACKGROUNDS)
      for (const shape of ["wide", "phone"] as const)
        expect(existsSync(join(process.cwd(), "public", headerBackgroundSrc(id, shape)))).toBe(
          true,
        );
  });

  it("writes a year-long, site-wide, lax cookie holding only the id", () => {
    const c = headerBackgroundCookie("coast");
    expect(c).toMatch(/^fbhub-header-bg=coast; /);
    expect(c).toContain("Path=/");
    expect(c).toContain("Max-Age=31536000");
    expect(c).toContain("SameSite=Lax");
  });
});
