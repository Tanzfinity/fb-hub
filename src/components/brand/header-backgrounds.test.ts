import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_HEADER_BACKGROUND,
  HEADER_BACKGROUNDS,
  headerBackgroundCookie,
  headerBackgroundImage,
  headerBackgroundSrc,
  HEADER_PHOTO_BUCKET,
  clearHeaderBackgroundCookie,
  isOwnHeaderPhotoPath,
  newHeaderPhotoPath,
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

  it("draws every picture in Sunrise colours: no navy, teal or green", () => {
    for (const id of HEADER_BACKGROUNDS) {
      for (const shape of ["wide", "phone"] as const) {
        const file = join(process.cwd(), "public", headerBackgroundSrc(id, shape));
        const svg = readFileSync(file, "utf8");
        const used = [...new Set(svg.toLowerCase().match(/#[0-9a-f]{3,8}\b/g))];
        expect(used.length, file).toBeGreaterThan(3);
        // Plum, mauve, rose, peach and cream all have at least as much red as green or blue.
        const cold = used.filter((hex) => {
          const full = hex.length === 4 ? hex.replace(/[0-9a-f]/g, "$&$&") : hex;
          const [r, g, b] = [1, 3, 5].map((i) => parseInt(full.slice(i, i + 2), 16));
          return g > r || b > r;
        });
        expect(cold, file).toEqual([]);
        expect(svg, file).not.toMatch(
          /\b(?:rgb|hsl)a?\(|(?:fill|stroke|stop-color)="(?!#|url\(|none)/,
        );
      }
    }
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

describe("header photos", () => {
  const org = "11111111-1111-4111-8111-111111111111";
  const user = "22222222-2222-4222-8222-222222222222";
  const file = "33333333-3333-4333-8333-333333333333";

  it("accepts only a photo in the person's own folder of this business", () => {
    expect(isOwnHeaderPhotoPath(`${org}/${user}/${file}.jpg`, org, user)).toBe(true);
    expect(isOwnHeaderPhotoPath(`${org}/${user}/${file}.webp`, org, user)).toBe(true);
    expect(isOwnHeaderPhotoPath(`${user}/${org}/${file}.jpg`, org, user)).toBe(false);
    expect(isOwnHeaderPhotoPath(`${org}/${user}/${file}.gif`, org, user)).toBe(false);
    expect(isOwnHeaderPhotoPath(`${org}/${user}/../${file}.jpg`, org, user)).toBe(false);
    expect(isOwnHeaderPhotoPath(`${org}/${user}/${file}.jpg/x`, org, user)).toBe(false);
  });

  it("builds a new photo path in that folder", () => {
    const path = newHeaderPhotoPath(org, user);
    expect(isOwnHeaderPhotoPath(path, org, user)).toBe(true);
    expect(path).not.toBe(newHeaderPhotoPath(org, user));
  });

  it("uses the private header-photos bucket and can forget the device choice", () => {
    expect(HEADER_PHOTO_BUCKET).toBe("header-photos");
    expect(clearHeaderBackgroundCookie()).toBe("fbhub-header-bg=; Path=/; Max-Age=0; SameSite=Lax");
  });
});

describe("headerBackgroundImage", () => {
  it("draws a drawn background as it is", () => {
    expect(headerBackgroundImage("tide", null, "wide")).toBe('url("/backgrounds/tide-wide.svg")');
  });

  it("puts the dark shade over a photo, with an even veil on phones", () => {
    const wide = headerBackgroundImage("photo", "https://x.test/p?token=a", "wide");
    expect(wide).toMatch(
      /^linear-gradient\(90deg, .*var\(--sidebar\).*\), url\("https:\/\/x\.test\/p\?token=a"\)$/,
    );
    const phone = headerBackgroundImage("photo", "https://x.test/p", "phone");
    expect(phone.match(/linear-gradient/g)).toHaveLength(2);
  });

  it("never lets a quote end the url", () => {
    expect(headerBackgroundImage("photo", 'https://x.test/a"b', "wide")).toContain(
      'url("https://x.test/a%22b")',
    );
  });

  it("uses the drawn default when a photo has no url", () => {
    expect(headerBackgroundImage("photo", null, "phone")).toBe(
      'url("/backgrounds/aurora-phone.svg")',
    );
  });
});
