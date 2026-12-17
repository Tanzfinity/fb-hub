import { describe, expect, it } from "vitest";
import { DEFAULT_PIN_KEYS, MAX_PINS, pinKey, pinsFor } from "./pins";
import type { NavItem } from "./nav-link";

const base = "/app/x";
const page = (path: string, icon = "tasks"): NavItem => ({
  href: path ? `${base}/${path}` : base,
  label: path || "overview",
  icon: icon as NavItem["icon"],
});
const PAGES = [
  page("", "overview"),
  page("today", "today"),
  page("inbox", "inbox"),
  page("approvals", "approvals"),
  page("rota", "rota"),
  page("tasks"),
  page("checklists", "checklists"),
  page("food-safety/haccp", "haccp"),
  page("staff", "staff"),
  page("events", "events"),
];
const keys = (items: NavItem[]) => items.map((i) => pinKey(i, base));

describe("pinKey", () => {
  it("names Overview 'overview' and other pages by their path under the workspace", () => {
    expect(pinKey(page(""), base)).toBe("overview");
    expect(pinKey(page("food-safety/haccp"), base)).toBe("food-safety/haccp");
  });
});

describe("pinsFor", () => {
  it("with nothing saved, uses the defaults: Overview, My work and Rota (Phase A4)", () => {
    expect(DEFAULT_PIN_KEYS).toEqual(["overview", "inbox", "rota"]);
    expect(keys(pinsFor(PAGES, base, null))).toEqual(["overview", "inbox", "rota"]);
  });

  it("keeps the saved order", () => {
    expect(keys(pinsFor(PAGES, base, ["rota", "events", "overview"]))).toEqual([
      "rota",
      "events",
      "overview",
    ]);
  });

  it("drops pages the person cannot open, duplicates and unknown keys", () => {
    const pages = PAGES.filter((p) => !p.href.endsWith("/approvals"));
    expect(keys(pinsFor(pages, base, ["approvals", "tasks", "tasks", "nope"]))).toEqual(["tasks"]);
    expect(keys(pinsFor(pages, base, null))).toEqual(["overview", "inbox", "rota"]);
  });

  it("has at most 6 pins", () => {
    expect(MAX_PINS).toBe(6);
    const all = PAGES.map((p) => pinKey(p, base));
    expect(pinsFor(PAGES, base, all)).toHaveLength(6);
  });

  it("an empty saved list means no pins", () => {
    expect(pinsFor(PAGES, base, [])).toEqual([]);
  });
});
