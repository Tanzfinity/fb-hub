import { describe, expect, it } from "vitest";
import { buildNavFixture, NAV_FIXTURES } from "@/components/app-shell/test-nav-model";
import type { NavModel } from "@/components/app-shell/nav-model";
import { areaTiles } from "./area-tiles";

const fixture = (name: keyof typeof NAV_FIXTURES) => buildNavFixture(NAV_FIXTURES[name]);

/** The menu's own first page of a tile's group (Rooms falls back to Maintenance). */
function firstOf(model: NavModel, key: string): string | undefined {
  return key === "rooms"
    ? (pageOf(model, "rooms") ?? pageOf(model, "maintenance"))
    : pageOf(model, key);
}
function pageOf(model: NavModel, key: string): string | undefined {
  const entry = model.entries.find((e) => e.key === key);
  if (!entry) return undefined;
  return entry.kind === "link"
    ? entry.item.href
    : entry.kind === "group"
      ? entry.items[0]?.href
      : undefined;
}

describe("areaTiles", () => {
  it("gives the owner with everything on four tiles in board order", () => {
    expect(areaTiles(fixture("(a) everything on, owner")).map((t) => t.key)).toEqual([
      "rooms",
      "fnb",
      "people",
      "safety",
    ]);
  });

  it("gives core only no tiles for groups that do not exist", () => {
    const model = fixture("(f) no optional modules (core only)");
    const keys = areaTiles(model).map((t) => t.key);
    for (const key of keys) expect(firstOf(model, key)).toBeDefined();
    for (const key of ["rooms", "fnb", "people", "safety"])
      if (!firstOf(model, key)) expect(keys).not.toContain(key);
  });

  it("hides the tile of every group the person does not have", () => {
    for (const name of Object.keys(NAV_FIXTURES) as (keyof typeof NAV_FIXTURES)[]) {
      const model = fixture(name);
      const keys = areaTiles(model).map((t) => t.key);
      const present = ["rooms", "fnb", "people", "safety"].filter((k) => firstOf(model, k));
      expect(keys, name).toEqual(present);
    }
  });

  it("frontline staff with a few modules get no tile for their hidden groups", () => {
    const model = fixture("(b) frontline staff with a few modules");
    const keys = areaTiles(model).map((t) => t.key);
    expect(keys.length).toBeLessThan(4);
    for (const key of ["rooms", "fnb", "people", "safety"])
      expect(keys.includes(key as never)).toBe(!!firstOf(model, key));
  });

  it("links each tile to the first page of its group in the menu", () => {
    for (const name of Object.keys(NAV_FIXTURES) as (keyof typeof NAV_FIXTURES)[]) {
      const model = fixture(name);
      for (const tile of areaTiles(model)) expect(tile.href, name).toBe(firstOf(model, tile.key));
    }
  });

  it("gives the Rooms tile to Maintenance, a one-page domain shown as a direct link", () => {
    const model = buildNavFixture({
      modules: ["maintenance"],
      perms: [],
      frontline: false,
      approver: false,
      seeSettings: false,
    });
    const maintenance = model.entries.find((e) => e.key === "maintenance");
    expect(maintenance?.kind).toBe("link");
    expect(areaTiles(model)).toContainEqual({ key: "rooms", href: firstOf(model, "rooms") });
    expect(firstOf(model, "rooms")).toBe("/app/x/maintenance");
  });

  it("gives no tiles for an empty menu", () => {
    expect(areaTiles({ pinned: [], entries: [], singles: [], footer: [] })).toEqual([]);
  });
});
