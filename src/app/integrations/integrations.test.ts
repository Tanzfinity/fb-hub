import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { INTEGRATIONS, getIntegration, lettermark, logoAltName } from "./integrations";

type ItemText = { summary?: string; brings?: string[]; where?: string; needs?: string };
const section = (messages as Record<string, unknown>).integrations as
  { items?: Record<string, ItemText>; topNote?: string; pmsNote?: string } | undefined;
const items = section?.items;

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

describe("wording", () => {
  it("keeps the guest-details sentence for hotel systems only", () => {
    expect(section?.topNote).toBeTruthy();
    expect(section?.topNote).not.toMatch(/guest/i);
    expect(section?.pmsNote).toMatch(/never stored/);
    expect(section?.pmsNote).not.toMatch(/counts only, not guest details/);
  });

  it("claims no item data for tills researched without it", () => {
    for (const k of ["toast", "tevalis", "zonal", "vita_mojo"])
      expect(items?.[k]?.where, k).not.toMatch(/items sold/i);
  });

  it("gives every category a heading for what moves, and outbound ones do not say it comes in", () => {
    const headings = (section as { detail?: { brings?: Record<string, string> } } | undefined)
      ?.detail?.brings;
    for (const i of INTEGRATIONS) expect(headings?.[i.category], i.key).toBeTruthy();
    expect(headings?.payroll).not.toMatch(/comes into/i);
    expect(headings?.accounting).not.toMatch(/comes into/i);
  });

  it("names the RezLynx operator code, not a user name", () => {
    expect(items?.rezlynx?.needs).toMatch(/operator code/);
    expect(items?.rezlynx?.needs).not.toMatch(/user name/);
  });

  it("matches the Little Hotelier summary to its list", () => {
    expect(items?.little_hotelier?.brings?.some((b) => /Occupancy/.test(b))).toBe(true);
    expect(items?.little_hotelier?.summary).toMatch(/occupancy/);
  });

  it("describes RezLynx in the future tense while it is in development", () => {
    expect(items?.rezlynx?.summary).toMatch(/^Will /);
    expect(items?.rezlynx?.where).toMatch(/^You will see/);
  });
});

describe("logo files", () => {
  const dir = join(process.cwd(), "public", "integrations");
  const svgs = readdirSync(dir).filter((f) => f.endsWith(".svg"));

  it("are all used by an entry", () => {
    const used = new Set(INTEGRATIONS.map((i) => i.logo).filter(Boolean));
    for (const f of readdirSync(dir)) expect(used, f).toContain(`/integrations/${f}`);
  });

  it("are inert SVGs: no scripts, foreign content, handlers or outside links", () => {
    expect(svgs.length).toBeGreaterThan(0);
    for (const f of svgs) {
      const svg = readFileSync(join(dir, f), "utf8");
      expect(svg, f).toMatch(/<svg[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
      expect(svg, f).not.toMatch(/<script|<foreignObject|<image|<a[\s>]|<iframe|<embed|<object/i);
      expect(svg, f).not.toMatch(/\son[a-z]+\s*=/i);
      expect(svg, f).not.toMatch(/javascript:|data:/i);
      for (const m of svg.matchAll(/(?:xlink:)?href\s*=\s*"([^"]*)"/g))
        expect(m[1], f).toMatch(/^#/);
      for (const m of svg.matchAll(/url\(\s*['"]?([^)'"]*)/g)) expect(m[1], f).toMatch(/^#/);
      expect(svg, f).not.toMatch(/@import/i);
    }
  });

  it("name the mark's real owner when it is a parent company's logo", () => {
    expect(logoAltName(getIntegration("opera_cloud")!)).toBe("Oracle");
    expect(logoAltName(getIntegration("zettle")!)).toBe("PayPal");
    expect(logoAltName(getIntegration("mews")!)).toBe("Mews");
    expect(logoAltName(getIntegration("sumup_pos")!)).toBe("SumUp");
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
