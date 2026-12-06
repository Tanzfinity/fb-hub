import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { INTEGRATIONS, lettermark } from "./integrations";

type ItemText = { summary?: string; brings?: string[]; where?: string; needs?: string };
const items = (
  (messages as Record<string, unknown>).integrations as { items?: unknown } | undefined
)?.items as Record<string, ItemText> | undefined;

describe("public integrations list", () => {
  it("never says available: every status is in development or planned", () => {
    for (const i of INTEGRATIONS) expect(["in_development", "planned"], i.key).toContain(i.status);
  });

  it("has exactly RezLynx, Mews, Cloudbeds and Little Hotelier in development", () => {
    const dev = INTEGRATIONS.filter((i) => i.status === "in_development").map((i) => i.key);
    expect(dev).toEqual(["rezlynx", "mews", "cloudbeds", "little_hotelier"]);
  });

  it("has unique, URL-safe keys", () => {
    const keys = INTEGRATIONS.map((i) => i.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(k).toMatch(/^[a-z0-9_]+$/);
  });

  it("only points at logo files that exist under public/", () => {
    for (const i of INTEGRATIONS) {
      if (i.logo === null) continue;
      expect(i.logo, i.key).toMatch(/^\/integrations\/[a-z0-9_-]+\.(svg|png)$/);
      expect(existsSync(join(process.cwd(), "public", i.logo)), i.logo).toBe(true);
    }
  });

  it("has wording for every entry", () => {
    for (const i of INTEGRATIONS) {
      const t = items?.[i.key];
      expect(t?.summary, i.key).toBeTruthy();
      expect(Array.isArray(t?.brings) && t.brings.length > 0, i.key).toBe(true);
      expect(t?.where, i.key).toBeTruthy();
      expect(t?.needs, i.key).toBeTruthy();
    }
  });

  it("makes no API claims for unresearched entries", () => {
    for (const i of INTEGRATIONS.filter((x) => !x.researched))
      expect(items?.[i.key]?.needs, i.key).toContain("subject to the supplier's access terms");
  });

  it("covers every category", () => {
    const cats = new Set(INTEGRATIONS.map((i) => i.category));
    expect([...cats].sort()).toEqual(["accounting", "epos", "payroll", "pms"]);
  });
});

describe("lettermark", () => {
  it("takes the first letters of the first two words", () => {
    expect(lettermark("Guestline RezLynx")).toBe("GR");
    expect(lettermark("Mews")).toBe("M");
    expect(lettermark("Little Hotelier (SiteMinder)")).toBe("LH");
    expect(lettermark("apaleo")).toBe("A");
  });
});
