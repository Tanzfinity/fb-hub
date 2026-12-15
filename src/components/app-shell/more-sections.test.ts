import { describe, expect, it } from "vitest";
import { flattenNav, NAV_GROUPS, sectionsOf, type NavGroupKey } from "./nav-model";
import { buildNavFixture, NAV_FIXTURES } from "./test-nav-model";
import { filterPages } from "./jump-filter";
import { filterMoreSections, jumpPages, moreAreaSections, moreSections } from "./more-sections";
import { HEADER_AREA_ORDER, type HeaderAreaKey } from "./header-areas";

const LABELS: Record<NavGroupKey, string> = {
  briefing: "Daily Briefing",
  operations: "Operations",
  guests: "Guests & Front Office",
  fnb: "Food & Beverage",
  rooms: "Rooms & Housekeeping",
  spa: "Spa & Wellness",
  people: "People & Workforce",
  finance: "Finance & Commercial",
  safety: "Safety & Compliance",
  maintenance: "Maintenance & Facilities",
  marketing: "Marketing",
  intelligence: "Reports & Insights",
};
const hrefs = (items: { href: string }[]) => items.map((i) => i.href);

describe("moreSections", () => {
  for (const [name, fixture] of Object.entries(NAV_FIXTURES)) {
    it(`More lists every flattenNav item under its group heading: ${name}`, () => {
      const model = buildNavFixture(fixture, LABELS);
      const sections = moreSections(model, LABELS);

      // Every page in the menu (Help included), once each, in menu order.
      expect(sections.flatMap((s) => hrefs(s.items))).toEqual(
        hrefs(flattenNav(model, { includeExternal: true })),
      );

      // Overview first, the groups in their fixed order, then the singles, then the foot.
      const order = ["pinned", ...NAV_GROUPS, "single", "footer"];
      const keys = sections.map((s) => s.key);
      expect(keys).toEqual(order.filter((k) => keys.includes(k as never)));

      // Each group's pages sit under that group's heading, one-page groups included.
      for (const entry of model.entries) {
        const section = sections.find((s) => s.key === entry.key);
        expect(section?.label).toBe(LABELS[entry.key]);
        expect(hrefs(section?.items ?? [])).toEqual(
          hrefs(entry.kind === "link" ? [entry.item] : entry.kind === "group" ? entry.items : []),
        );
      }
      // No empty sections, and only groups carry a heading.
      for (const s of sections) {
        expect(s.items.length).toBeGreaterThan(0);
        expect(!!s.label).toBe((NAV_GROUPS as readonly string[]).includes(s.key));
      }
      expect(sections.find((s) => s.key === "footer")?.items.at(-1)?.href).toBe("/help");
    });
  }
});

describe("filterMoreSections", () => {
  const model = buildNavFixture(NAV_FIXTURES["(a) everything on, owner"], LABELS);
  const sections = moreSections(model, LABELS);

  it("keeps everything when nothing is typed", () => {
    expect(filterMoreSections(sections, "  ")).toEqual(sections);
  });

  it("keeps matching pages under their headings, case-insensitively, and drops empty sections", () => {
    const found = filterMoreSections(sections, "STOCK");
    expect(found.map((s) => s.key)).toEqual(["fnb"]);
    expect(hrefs(found[0].items)).toEqual(["/app/x/stock"]);
  });

  it("matches a group's name, so “people” lists the whole group", () => {
    const found = filterMoreSections(sections, "people");
    const people = sections.find((s) => s.key === "people")!;
    expect(found.find((s) => s.key === "people")?.items).toEqual(people.items);
  });

  it("returns nothing when no page matches", () => {
    expect(filterMoreSections(sections, "zzz")).toEqual([]);
  });
});

describe("jumpPages", () => {
  // Words that name a group, including one-page groups (Rooms holds only Maintenance).
  const QUERIES = [...Object.values(LABELS), "rooms", "maintenance", "safety", "people"];

  for (const [name, fixture] of Object.entries(NAV_FIXTURES)) {
    it(`the jump box and the More filter find the same pages for a group's name: ${name}`, () => {
      const model = buildNavFixture(fixture, LABELS);
      const sections = moreSections(model, LABELS);
      const pages = jumpPages(model, LABELS);
      // The jump box holds the menu's pages (Help left out), in menu order.
      expect(hrefs(pages)).toEqual(hrefs(flattenNav(model)));
      for (const q of QUERIES) {
        // The same pages; the jump box ranks them, the More page keeps menu order.
        const jump = hrefs(filterPages(pages, q, pages.length)).sort();
        const more = filterMoreSections(sections, q)
          .flatMap((s) => s.items)
          .filter((i) => !i.external);
        expect(jump, q).toEqual(hrefs(more).sort());
      }
    });
  }

  it("gives a one-page group's page its group's name", () => {
    const model = buildNavFixture(NAV_FIXTURES["(a) everything on, owner"], LABELS);
    expect(hrefs(filterPages(jumpPages(model, LABELS), "facilities"))).toEqual([
      "/app/x/maintenance",
    ]);
  });
});

describe("moreSections with area dashboards (owner, 11/12/2026)", () => {
  const model = buildNavFixture(NAV_FIXTURES["(a) everything on, owner"], LABELS);
  const sections = moreSections(model, LABELS, "{area} overview");
  const of = (key: string) => sections.find((s) => s.key === key)!;

  it("opens each area's dashboard first, then lists its sections for quick jumps", () => {
    const people = model.entries.find((e) => e.key === "people")!;
    if (people.kind !== "group") throw new Error("fixture: People is a group");
    expect(of("people").items[0]).toMatchObject({
      href: "/app/x/areas/people",
      label: "People & Workforce overview",
    });
    expect(hrefs(of("people").items.slice(1))).toEqual(hrefs(people.items));
  });

  it("puts Daily Briefing's own dashboard first (owner, 12/12/2026)", () => {
    expect(hrefs(of("briefing").items).filter((h) => h.includes("/areas/"))).toEqual([
      "/app/x/areas/briefing",
    ]);
  });
});

describe("moreAreaSections: More grouped like the header (owner, 12/12/2026)", () => {
  const AREAS: Record<HeaderAreaKey, string> = {
    briefing: "Briefing",
    operations: "Operations",
    fnb: "Food & Beverage",
    people: "People",
    safety: "Safety & Compliance",
    rooms: "Rooms & Housekeeping",
    spa: "Spa & Wellness",
    finance: "Finance & Commercial",
    reports: "Reports & Insights",
  };
  for (const [name, fixture] of Object.entries(NAV_FIXTURES)) {
    it(`keeps exactly the links the More page had, once each: ${name}`, () => {
      const model = buildNavFixture(fixture, LABELS);
      const before = moreSections(model, LABELS, "{area} overview").flatMap((s) => hrefs(s.items));
      const after = moreAreaSections(model, AREAS, LABELS, "{area} overview").flatMap((s) =>
        hrefs(s.items),
      );
      expect(new Set(after).size).toBe(after.length);
      expect([...after].sort()).toEqual([...before].sort());
    });
  }

  it("lists Overview, then the header areas in order with their names, then the foot", () => {
    const model = buildNavFixture(NAV_FIXTURES["(a) everything on, owner"], LABELS);
    const sections = moreAreaSections(model, AREAS, LABELS, "{area} overview");
    expect(sections[0]).toMatchObject({ key: "pinned", items: model.pinned });
    expect(sections.at(-1)).toMatchObject({ key: "footer", items: model.footer });
    const areas = sections.slice(1, -1);
    expect(areas.map((s) => s.key)).toEqual(
      HEADER_AREA_ORDER.filter((k) => areas.some((s) => s.key === k)),
    );
    for (const s of areas) {
      expect(s.area).toBe(s.key);
      expect(s.label).toBe(AREAS[s.key as HeaderAreaKey]);
    }
  });

  it("keeps each domain's dashboard first under its own name (Safety holds Maintenance)", () => {
    const model = buildNavFixture(NAV_FIXTURES["(a) everything on, owner"], LABELS);
    const sections = moreAreaSections(model, AREAS, LABELS, "{area} overview");
    const people = sections.find((s) => s.key === "people")!;
    expect(people.items[0]).toMatchObject({
      href: "/app/x/areas/people",
      label: "People & Workforce overview",
    });
    const safety = hrefs(sections.find((s) => s.key === "safety")!.items);
    expect(safety).toContain("/app/x/areas/safety");
    const maintenance = model.entries.find((e) => e.key === "maintenance")!;
    if (maintenance.kind === "soon") throw new Error("fixture: Maintenance is on");
    for (const h of hrefs(sectionsOf(maintenance))) expect(safety).toContain(h);
  });
});
