import { describe, expect, it } from "vitest";
import {
  filterPages,
  jumpPopup,
  withHelpAndSettings,
  withWords,
  type JumpItem,
} from "./jump-filter";
import messages from "@/messages/en-GB.json";
import { menuJumpPages, menuPagesOf } from "./menu-map";
import { flattenNav } from "./nav-model";
import { OWNER_MENUS, OWNER_MODEL, OWNER_SETTINGS } from "./test-menus";

const items: JumpItem[] = [
  { label: "Overview", href: "/o" },
  { label: "Checklists", href: "/t", group: "Operations" },
  { label: "Allergens", href: "/al", group: "F&B" },
  { label: "Food safety", href: "/fs", group: "Safety & Compliance" },
  { label: "Audits", href: "/au", group: "Safety & Compliance" },
  { label: "Rota", href: "/r", group: "People" },
  { label: "Timesheets", href: "/ts", group: "People" },
  { label: "Clock in", href: "/c", group: "People" },
  { label: "Team", href: "/tm", group: "People" },
  { label: "Control room", href: "/cr" },
];

const labels = (list: JumpItem[]) => list.map((i) => i.label);

describe("filterPages", () => {
  it("puts label-prefix matches first", () => {
    expect(labels(filterPages(items, "rot"))[0]).toBe("Rota");
    // "Operations" holds "ti", so Checklists follows on its group.
    expect(labels(filterPages(items, "ti"))).toEqual(["Timesheets", "Checklists"]);
  });

  it("ranks a label match before pages in a matching group", () => {
    expect(labels(filterPages(items, "safety"))).toEqual(["Food safety", "Audits"]);
  });

  it("ranks prefix, then contains, then group, keeping order otherwise", () => {
    expect(labels(filterPages(items, "co"))).toEqual(["Control room", "Food safety", "Audits"]);
    expect(labels(filterPages(items, "ROTA"))).toEqual(["Rota"]);
    expect(labels(filterPages(items, "e")).slice(0, 2)).toEqual(["Overview", "Checklists"]);
  });

  it("ignores case and surrounding spaces", () => {
    expect(labels(filterPages(items, "  TEAM "))).toEqual(["Team"]);
  });

  it("honours the limit", () => {
    expect(filterPages(items, "e", 3)).toHaveLength(3);
    expect(filterPages(items, "e").length).toBeLessThanOrEqual(8);
  });

  it("returns nothing for an empty query", () => {
    expect(filterPages(items, "")).toEqual([]);
    expect(filterPages(items, "   ")).toEqual([]);
  });
});

describe("jumpPopup", () => {
  it("stays closed after one character that matches no page", () => {
    expect(jumpPopup(true, "z", 0)).toEqual({ showPopup: false, expanded: false });
  });

  it("opens for one character that matches a page", () => {
    expect(jumpPopup(true, "t", 3)).toEqual({ showPopup: true, expanded: true });
  });

  it("opens from two characters even with no page (search and the no-pages hint)", () => {
    expect(jumpPopup(true, "zz", 1)).toEqual({ showPopup: true, expanded: true });
    expect(jumpPopup(true, "zz", 0)).toEqual({ showPopup: true, expanded: false });
  });

  it("stays closed while not focused or empty", () => {
    expect(jumpPopup(false, "time", 2)).toEqual({ showPopup: false, expanded: false });
    expect(jumpPopup(true, "", 0)).toEqual({ showPopup: false, expanded: false });
  });

  it("opens on an empty field when there are recent pages to offer (17/12/2026)", () => {
    expect(jumpPopup(true, "", 2)).toEqual({ showPopup: true, expanded: true });
  });
});

describe("withHelpAndSettings", () => {
  const nav: JumpItem[] = [
    { label: "Overview", href: "/o" },
    { label: "Settings", href: "/app/x/settings" },
  ];
  const settings: JumpItem[] = [
    { label: "Organisation", href: "/app/x/settings" },
    { label: "Roles and permissions", href: "/app/x/settings/roles" },
  ];
  const guides = [
    { slug: "invite-your-team", title: "Invite your team" },
    { slug: "count-your-stock", title: "Count your stock" },
  ];
  const all = withHelpAndSettings(nav, settings, guides, { settings: "Settings", help: "Help" });

  it("adds settings pages the menu lacks, under the Settings group", () => {
    expect(labels(filterPages(all, "roles"))).toEqual(["Roles and permissions"]);
    expect(filterPages(all, "roles")[0].group).toBe("Settings");
  });

  it("does not repeat a page the menu already has", () => {
    expect(all.filter((i) => i.href === "/app/x/settings")).toHaveLength(1);
  });

  it("finds help guides by title, opening the guide", () => {
    const hit = filterPages(all, "invite");
    expect(hit).toEqual([
      { label: "Invite your team", href: "/help/invite-your-team", group: "Help" },
    ]);
  });

  it("keeps menu pages ahead of settings and help at the same rank", () => {
    const list = withHelpAndSettings([{ label: "Stock", href: "/s" }], [], guides, {
      settings: "Settings",
      help: "Help",
    });
    expect(labels(filterPages(list, "co"))).toEqual(["Count your stock"]);
    expect(labels(filterPages(list, "st"))).toEqual(["Stock", "Count your stock"]);
  });
});

describe("the words people use", () => {
  const words = messages.app.jump.words as Record<string, string>;
  const pages = withHelpAndSettings(
    withWords(
      menuJumpPages({
        menus: OWNER_MENUS,
        settings: OWNER_SETTINGS,
        pages: [...flattenNav(OWNER_MODEL), ...OWNER_MENUS.flatMap(menuPagesOf)],
        settingsLabel: "Settings",
      }),
      "/app/x",
      words,
    ),
    [],
    [
      { slug: "holiday", title: "Holiday, wages and labour" },
      { slug: "fridge", title: "Fridge, waste report, staff report, shift swap" },
    ],
    { settings: "Settings", help: "Help" },
  );
  const first = (q: string) => filterPages(pages, q).map((p) => p.href.replace("/app/x", ""));

  it.each([
    ["holiday", "/rota/leave"],
    ["wages", "/staff/pay"],
    ["labour", "/rota/planning"],
    ["fridge", "/food-safety"],
    ["shift swap", "/rota"],
    ["waste report", "/stock/waste"],
    ["staff report", "/staff/reports"],
  ])("%s finds its page, before any help article", (q, path) => {
    const found = first(q);
    expect(found).toContain(path);
    expect(found[0]).not.toMatch(/^\/help\//);
    // The page most people mean is near the top, not last of eight.
    expect(found.indexOf(path)).toBeLessThan(3);
  });

  // One word per action (owner, 01/01/2027): the words that went are still found.
  it.each([
    ["rota set-up", "/rota/planning"],
    ["rota setup", "/rota/planning"],
    ["HR set-up", "/staff/hr-setup"],
    ["hr set up", "/staff/hr-setup"],
    ["finance set-up", "/finance/setup"],
    ["bills set-up", "/finance/setup"],
    ["daily close set-up", "/finance/setup"],
    ["rooms set-up", "/housekeeping/setup"],
    ["spa set-up", "/spa/setup"],
    ["clocking set-up", "/rota/timesheets"],
    ["all reports", "/reports"],
    ["log an issue", "/issues"],
    ["report an issue", "/issues"],
    ["record temperature", "/food-safety"],
    ["log a temperature", "/food-safety"],
    ["temperature check", "/food-safety"],
    ["write handover", "/handovers"],
    ["handover note", "/handovers"],
    ["handovers", "/handovers"],
    ["set up requirements", "/staff/competency"],
  ])("the earlier words %s still find their page", (q, path) => {
    expect(first(q)[0]).toBe(path);
  });

  it("only names pages that exist", () => {
    const known = new Set([...pages.map((p) => p.href.replace("/app/x", "")), "/settings/people"]);
    expect(Object.keys(words).filter((path) => !known.has(path))).toEqual([]);
  });

  it("never adds a page the person does not have", () => {
    expect(withWords([{ label: "Rota", href: "/app/x/rota" }], "/app/x", words)).toHaveLength(1);
  });
});
