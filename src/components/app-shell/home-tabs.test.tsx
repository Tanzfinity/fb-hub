import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AreaTabs } from "./area-tabs";
import { homeTabs } from "./home-tabs";
import { NAV_FIXTURES, buildNavFixture, testNavModel as model } from "./test-nav-model";

let pathname = "/app/x";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

const LABELS = { overview: "Overview", sections: "{area} sections", home: "Home" };
const html = (path: string, m = model) => {
  pathname = path;
  return renderToStaticMarkup(<AreaTabs model={m} labels={LABELS} />);
};
const current = (markup: string) =>
  [
    ...markup.matchAll(
      /<a [^>]*aria-current="page"[^>]*href="([^"]+)"|<a [^>]*href="([^"]+)"[^>]*aria-current="page"/g,
    ),
  ].map((x) => x[1] ?? x[2]);

describe("homeTabs (Phase A1, 17/12/2026)", () => {
  it("gives Overview and Today on either page, and nothing elsewhere", () => {
    expect(homeTabs(model, "/app/x")?.map((t) => t.href)).toEqual(["/app/x", "/app/x/today"]);
    expect(homeTabs(model, "/app/x/today")?.map((t) => t.href)).toEqual(["/app/x", "/app/x/today"]);
    expect(homeTabs(model, "/app/x/rota")).toBeNull();
  });

  it("has no tab row for someone without Today (frontline staff)", () => {
    const frontline = buildNavFixture(NAV_FIXTURES["(b) frontline staff with a few modules"]);
    expect(homeTabs(frontline, "/app/x")).toBeNull();
  });
});

describe("AreaTabs on the home page", () => {
  it("shows the same Overview and Today row on both, with the open tab marked", () => {
    const home = html("/app/x");
    expect(home).toContain('aria-label="Home"');
    expect(current(home)).toEqual(["/app/x"]);
    const today = html("/app/x/today");
    expect(current(today)).toEqual(["/app/x/today"]);
    expect([...today.matchAll(/href="([^"]+)"/g)].map((x) => x[1])).toEqual([
      "/app/x",
      "/app/x/today",
    ]);
  });
});
