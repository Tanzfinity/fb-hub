import { describe, expect, it } from "vitest";
import { contrastRatio } from "@/lib/contrast";
import { flattenNav } from "./nav-model";
import { HEADER_AREA_COLOURS, headerAreas, type HeaderAreaKey } from "./header-areas";
import { NAV_FIXTURES, buildNavFixture } from "./test-nav-model";

const LABELS: Record<HeaderAreaKey, string> = {
  operations: "Operations",
  fnb: "Food & Bev",
  events: "Events",
  rooms: "Rooms & Spa",
  people: "People & Pay",
  safety: "Safety & Compliance",
  reports: "Reports",
};

const OWNER = NAV_FIXTURES["(a) everything on, owner"];
const everything = () =>
  buildNavFixture({
    ...OWNER,
    modules: [...OWNER.modules, "housekeeping", "spa", "hr_pay"],
    perms: [...OWNER.perms, "housekeeping.view", "spa.view", "pay.manage", "rota.manage"],
    reports: true,
    regulatory: true,
  });
const area = (key: HeaderAreaKey) => headerAreas(everything(), LABELS).find((a) => a.key === key)!;
const hrefs = (key: HeaderAreaKey) => area(key).pages.map((p) => p.href);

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

  it("seven areas in the owner's order (17/12/2026): Events on its own", () => {
    expect(headerAreas(everything(), LABELS).map((a) => a.key)).toEqual([
      "operations",
      "fnb",
      "events",
      "rooms",
      "people",
      "safety",
      "reports",
    ]);
  });

  it("Events is its own area, not part of Food & Beverage", () => {
    expect(hrefs("events")).toEqual(["/app/x/events"]);
    expect(area("events").home.href).toBe("/app/x/events");
    expect(hrefs("fnb")).not.toContain("/app/x/events");
  });

  it("no Events area when the module is off", () => {
    const model = buildNavFixture({
      ...OWNER,
      modules: OWNER.modules.filter((m) => m !== "events"),
    });
    expect(headerAreas(model, LABELS).some((a) => a.key === "events")).toBe(false);
  });

  it("Operations holds Briefings and the Assistant, and opens the Operations dashboard", () => {
    expect(hrefs("operations")).toEqual(
      expect.arrayContaining(["/app/x/briefings", "/app/x/checklists", "/app/x/actions"]),
    );
    expect(area("operations").home.href).toBe("/app/x/areas/operations");
  });

  it("Rooms & Spa holds Housekeeping and the Spa pages", () => {
    expect(hrefs("rooms")).toEqual(
      expect.arrayContaining(["/app/x/housekeeping", "/app/x/spa", "/app/x/spa/diary"]),
    );
  });

  it("People & Pay holds the rota, staff, labour and pay", () => {
    expect(hrefs("people")).toEqual(
      expect.arrayContaining([
        "/app/x/rota",
        "/app/x/staff",
        "/app/x/rota/planning",
        "/app/x/staff/pay",
      ]),
    );
    expect(area("people").home.href).toBe("/app/x/areas/people");
  });

  it("Safety & Compliance holds Maintenance and Regulatory, with Regulatory's live count", () => {
    expect(hrefs("safety")).toEqual(
      expect.arrayContaining(["/app/x/food-safety", "/app/x/maintenance", "/app/x/regulatory"]),
    );
    const reg = area("safety").pages.find((p) => p.href === "/app/x/regulatory");
    expect(reg?.liveBadge).toBe("regulatory");
  });

  it("Regulatory is left out when the person cannot see it", () => {
    const model = buildNavFixture({ ...OWNER, regulatory: false });
    expect(flattenNav(model).some((p) => p.href === "/app/x/regulatory")).toBe(false);
  });

  it("Spa alone still makes a Rooms & Spa area that opens the Spa dashboard", () => {
    const model = buildNavFixture({
      ...OWNER,
      modules: [...OWNER.modules, "spa"],
      perms: [...OWNER.perms, "spa.view"],
    });
    const rooms = headerAreas(model, LABELS).find((a) => a.key === "rooms")!;
    expect(rooms.home.href).toBe("/app/x/spa");
  });

  it("every area's dark shade reads on its tint (4.5:1 or more)", () => {
    for (const { dark, tint } of Object.values(HEADER_AREA_COLOURS))
      expect(contrastRatio(dark, tint)).toBeGreaterThanOrEqual(4.5);
  });

  it("has a disc, dark shade and tint for every area", () => {
    expect(Object.keys(HEADER_AREA_COLOURS)).toHaveLength(7);
    // Events takes the amber the Briefing area had.
    expect(HEADER_AREA_COLOURS.events).toEqual({
      disc: "#F2A516",
      dark: "#8A4B06",
      tint: "#FFF3D6",
    });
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
