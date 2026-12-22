import { describe, expect, it } from "vitest";
import { guideForPath, helpGuides } from "./guides";

const at = (rest: string) => guideForPath(`/app/oakmere${rest}`)?.slug;

describe("guideForPath (Phase A5: help on every page)", () => {
  it("finds the guide for a page and for the pages below it", () => {
    expect(at("/stock")).toBe("count-your-stock");
    expect(at("/stock/items/123")).toBe("count-your-stock");
    expect(at("/events/abc/sheet")).toBe("plan-an-event");
  });

  it("prefers the most specific route", () => {
    expect(at("/rota")).toBe("build-and-publish-the-rota");
    expect(at("/rota/me")).toBe("your-shifts-and-leave");
    expect(at("/rota/clocking")).toBe("use-the-clock-in-tablet");
    expect(at("/food-safety")).toBe("record-temperatures-cleaning-and-deliveries");
    expect(at("/food-safety/haccp/plan")).toBe("haccp-and-suppliers");
  });

  it("matches whole path segments only", () => {
    expect(at("/rotation")).toBeUndefined();
    expect(at("/spa-extra")).toBeUndefined();
  });

  it("gives Overview its own guide, only on the Overview itself", () => {
    expect(at("")).toBe("find-your-way-around");
    expect(at("/")).toBe("find-your-way-around");
  });

  it("covers the new guides", () => {
    expect(at("/spa")).toBe("spa-treatments-and-bookings");
    expect(at("/departments/abc")).toBe("your-department-dashboard");
    expect(at("/housekeeping/lost-property")).toBe("housekeeping-and-lost-property");
    expect(at("/kitchen")).toBe("restaurant-kitchen-and-bar");
    expect(at("/inbox")).toBe("my-work-and-search");
    expect(at("/search")).toBe("my-work-and-search");
    expect(at("/stock/costing")).toBe("cost-a-dish");
    expect(at("/stock")).toBe("count-your-stock");
  });

  it("gives nothing outside a workspace or for a page with no guide", () => {
    expect(guideForPath("/help")).toBeUndefined();
    expect(at("/settings/roles/abc")).toBeUndefined();
  });

  it("never gives two guides the same route", () => {
    const routes = helpGuides.flatMap((g) => g.routes ?? []);
    expect(new Set(routes).size).toBe(routes.length);
  });
});
