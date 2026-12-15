import { describe, expect, it } from "vitest";
import { contrastRatio } from "@/lib/contrast";
import { flattenNav } from "./nav-model";
import { HEADER_AREA_COLOURS, headerAreas, type HeaderAreaKey } from "./header-areas";
import { NAV_FIXTURES, buildNavFixture } from "./test-nav-model";

const LABELS: Record<HeaderAreaKey, string> = {
  briefing: "Briefing",
  operations: "Operations",
  fnb: "Food & Bev",
  people: "People",
  safety: "Safety",
  rooms: "Rooms",
  spa: "Spa",
  finance: "Finance",
  reports: "Reports",
};

describe("headerAreas", () => {
  it.each(Object.entries(NAV_FIXTURES))(
    "every page in the menu appears in exactly one header area or in pinned/footer: %s",
    (_name, fixture) => {
      const model = buildNavFixture(fixture, undefined, { soon: true });
      const areas = headerAreas(model, LABELS);
      const placed = [
        ...model.pinned.map((i) => i.href),
        ...model.footer.map((i) => i.href),
        ...areas.flatMap((a) => a.pages.map((p) => p.href)),
      ];
      for (const item of flattenNav(model, { includeExternal: true }))
        expect(placed.filter((h) => h === item.href)).toHaveLength(1);
      expect(placed).toHaveLength(new Set(placed).size);
    },
  );

  it("an area with no visible pages is omitted", () => {
    const model = buildNavFixture({
      modules: ["tasks"],
      perms: [],
      frontline: true,
      approver: false,
      seeSettings: false,
    });
    const keys = headerAreas(model, LABELS).map((a) => a.key);
    expect(keys).toEqual(["operations"]);
    for (const a of headerAreas(model, LABELS)) expect(a.pages.length).toBeGreaterThan(0);
  });

  it("Maintenance sits in safety and keeps its label", () => {
    const model = buildNavFixture(NAV_FIXTURES["(a) everything on, owner"]);
    const safety = headerAreas(model, LABELS).find((a) => a.key === "safety")!;
    const maintenance = safety.pages.find((p) => p.href === "/app/x/maintenance");
    expect(maintenance?.label).toBe("maintenance");
    expect(headerAreas(model, LABELS).some((a) => (a.key as string) === "maintenance")).toBe(false);
  });

  it("reports holds Reports and Intelligence", () => {
    const model = buildNavFixture({ ...NAV_FIXTURES["(a) everything on, owner"], reports: true });
    const reports = headerAreas(model, LABELS).find((a) => a.key === "reports")!;
    expect(reports.pages.map((p) => p.href)).toContain("/app/x/reports");
    expect(reports.home.href).toBe("/app/x/areas/intelligence");
    expect(reports.label).toBe("Reports");
  });

  it("area order is briefing, operations, fnb, people, safety, rooms, finance, reports", () => {
    const model = buildNavFixture(
      {
        ...NAV_FIXTURES["(a) everything on, owner"],
        modules: [...NAV_FIXTURES["(a) everything on, owner"].modules, "housekeeping", "hr_pay"],
        perms: [
          ...NAV_FIXTURES["(a) everything on, owner"].perms,
          "housekeeping.view",
          "pay.manage",
        ],
        reports: true,
      },
      undefined,
      { soon: true },
    );
    expect(headerAreas(model, LABELS).map((a) => a.key)).toEqual([
      "briefing",
      "operations",
      "fnb",
      "people",
      "safety",
      "rooms",
      "finance",
      "reports",
    ]);
  });

  it("Spa comes after Rooms when the module is on (owner, 15/12/2026)", () => {
    const owner = NAV_FIXTURES["(a) everything on, owner"];
    const model = buildNavFixture({
      ...owner,
      modules: [...owner.modules, "housekeeping", "spa"],
      perms: [...owner.perms, "housekeeping.view", "spa.view"],
    });
    const keys = headerAreas(model, LABELS).map((a) => a.key);
    expect(keys.indexOf("spa")).toBe(keys.indexOf("rooms") + 1);
    const spa = headerAreas(model, LABELS).find((a) => a.key === "spa")!;
    expect(spa.home.href).toBe("/app/x/spa");
  });

  it("every area's dark shade reads on its tint (4.5:1 or more)", () => {
    for (const { dark, tint } of Object.values(HEADER_AREA_COLOURS))
      expect(contrastRatio(dark, tint)).toBeGreaterThanOrEqual(4.5);
  });

  it("has a disc, dark shade and tint for every area", () => {
    expect(Object.keys(HEADER_AREA_COLOURS)).toHaveLength(9);
    expect(HEADER_AREA_COLOURS.fnb).toEqual({ disc: "#EE6A2C", dark: "#A6400C", tint: "#FFE7DA" });
  });
});

describe("the Reports area has one name (owner, 12/12/2026)", () => {
  it("its dashboard and menu name match the header's Reports & Insights", async () => {
    const messages = (await import("@/messages/en-GB.json")).default;
    expect(messages.app.nav.groups.intelligence).toBe("Reports & Insights");
    expect(messages.app.header.areaNames.reports).toBe(messages.app.nav.groups.intelligence);
  });
});
