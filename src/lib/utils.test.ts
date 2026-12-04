import { describe, expect, it } from "vitest";
import { safeNextPath, slugify } from "./utils";

describe("safeNextPath", () => {
  it("allows internal paths", () => {
    expect(safeNextPath("/app/the-anchor")).toBe("/app/the-anchor");
  });

  it("keeps the query string", () => {
    expect(safeNextPath("/app/x/staff/pay?week=2026-12-01")).toBe(
      "/app/x/staff/pay?week=2026-12-01",
    );
  });

  it.each([
    "//evil.com",
    "https://evil.com",
    "/\\evil.com",
    "/\t/evil.com",
    "/\n/evil.com",
    "/\r\n//evil.com",
    "/app\\..\\\\evil.com",
    "evil",
    "",
    undefined,
    42,
  ])("rejects %s", (value) => {
    expect(safeNextPath(value)).toBe("/app");
  });
});

describe("slugify", () => {
  it("creates a URL-friendly slug", () => {
    expect(slugify("The Red Lion & Co.")).toBe("the-red-lion-and-co");
  });

  it("removes accents", () => {
    expect(slugify("Café Crème")).toBe("cafe-creme");
  });

  it("limits length to 48 characters", () => {
    expect(slugify("a".repeat(60)).length).toBe(48);
  });
});
