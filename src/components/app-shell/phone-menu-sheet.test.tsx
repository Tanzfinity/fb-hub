import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MenuSheet, type MenuSheetProps } from "./phone-menu-sheet";
import type { MenuView } from "./phone-menu-state";
import { managerTiles } from "./phone-tiles-shape";
import { OWNER_MENUS, OWNER_SETTINGS } from "./test-menus";

vi.mock("@/app/(auth)/actions", () => ({ signOut: async () => {} }));
vi.mock("next-intl", () => ({ useTranslations: () => (k: string) => k }));
vi.mock("next/navigation", () => ({ usePathname: () => "/app/x", useSearchParams: () => null }));

const props: MenuSheetProps = {
  menus: OWNER_MENUS,
  tiles: managerTiles(OWNER_MENUS, {
    settings: "Settings",
    allPages: { href: "/app/x/more", label: "All pages", icon: "more" },
  }),
  lines: { kitchen: "Prep and kitchen checks", "/app/x/settings": "People, roles" },
  property: <p>Oakmere House</p>,
  search: { href: "/app/x/search", label: "Search" },
  newMenu: <button type="button">New</button>,
  assistant: { href: "/app/x/assistant", label: "Manager Assistant", icon: "assistant" },
  settings: OWNER_SETTINGS.filter((s) => s.href !== "/help"),
  help: OWNER_SETTINGS.find((s) => s.href === "/help"),
  name: "Alex Taylor",
  roleLine: "Owner · Oakmere House Hotel",
  profileHref: "/app/x/me",
  showSecurity: true,
  organisations: [
    { id: "o1", name: "Oakmere", slug: "x" },
    { id: "o2", name: "Riverside", slug: "y" },
  ],
  currentOrgId: "o1",
  labels: {
    title: "Menu",
    back: "Back",
    close: "Close menu",
    tiles: "Areas",
    settings: "Settings",
    profile: "My details",
    account: "Account",
    theme: "Theme",
    security: "Security",
    legal: "Legal",
    newTab: "(opens in a new tab)",
    switchBusiness: "Switch business",
    newBusiness: "New business",
    signOut: "Sign out",
  },
};
const html = (p: Partial<MenuSheetProps> = {}, view: MenuView | null = "tiles") =>
  renderToStaticMarkup(<MenuSheet {...props} {...p} id="menu" view={view} />);
const hrefs = (m: string) => [...m.matchAll(/<a [^>]*href="([^"]*)"/g)].map((x) => x[1]);
const pagesOf = (m: string) => hrefs(m).filter((h) => h !== "/app/x/search");

describe("MenuSheet (design 2026-12-23)", () => {
  it("fills the page under the header, named by its heading, and is hidden while closed", () => {
    const markup = html();
    expect(markup).toMatch(/^<section [^>]*id="menu"/);
    expect(markup.match(/^<section [^>]*>/)?.[0]).not.toContain("hidden=");
    const labelled = markup.match(/aria-labelledby="([^"]+)"/)?.[1];
    expect(markup).toMatch(new RegExp(`<h1 id="${labelled}"[^>]*>Menu</h1>`));
    expect(html({}, null)).toMatch(/^<section [^>]*hidden=""/);
  });

  it("starts with New, then the 3D tiles, then Manager Assistant and Help", () => {
    const markup = html();
    expect(markup.indexOf(">New<")).toBeLessThan(markup.indexOf("data-tile"));
    expect([...markup.matchAll(/data-tile="([^"]*)"/g)].map((m) => m[1])).toEqual([
      ...OWNER_MENUS.map((m) => m.key),
      "departments",
      "settings",
      "allpages",
    ]);
    expect(pagesOf(markup).slice(-2)).toEqual(["/app/x/assistant", "/help"]);
    expect(hrefs(html({ assistant: undefined }))).not.toContain("/app/x/assistant");
    expect(markup).toMatch(/<a (?=[^>]*href="\/help")(?=[^>]*target="_blank")[^>]*>/);
    expect(markup).toMatch(/<button[^>]*aria-label="Close menu"/);
  });

  it("an area shows its grouped pages with a line about each, Back and search", () => {
    const markup = html({}, "fnb");
    expect(markup).toMatch(/<button[^>]*aria-label="Back"/);
    expect(markup).toMatch(/<h1[^>]*>Food &amp; Beverage<\/h1>/);
    expect([...markup.matchAll(/<h2[^>]*>([^<]*)/g)].map((m) => m[1])).toEqual([
      "Service",
      "Menus and allergens",
      "Stock",
    ]);
    const fnb = OWNER_MENUS.find((m) => m.key === "fnb")!;
    expect(pagesOf(markup)).toEqual(fnb.columns.flatMap((c) => c.pages.map((p) => p.href)));
    expect(markup).toContain("Prep and kitchen checks");
    expect(markup).not.toContain(">New<");
  });

  it("an area the person does not have shows the tiles", () => {
    expect(html({ menus: [] }, "finance")).toContain("data-tile");
  });

  it("Settings shows the settings pages, then the account", () => {
    const markup = html({}, "settings");
    expect(markup).toMatch(/<button[^>]*aria-label="Back"/);
    expect(pagesOf(markup).slice(0, props.settings.length)).toEqual(
      props.settings.map((s) => s.href),
    );
  });

  it("has the account rows: details, theme, security when allowed, legal, businesses, sign out", () => {
    const markup = html({}, "settings");
    expect(markup).toContain("Owner · Oakmere House Hotel");
    expect(markup).toMatch(/<a [^>]*href="\/app\/x\/me"[^>]*>My details</);
    expect(markup).toContain(">Theme<");
    expect(markup).toMatch(/<a (?=[^>]*href="\/legal")(?=[^>]*target="_blank")[^>]*>/);
    expect(markup).toMatch(/<a (?=[^>]*href="\/app\/x")(?=[^>]*aria-current="true")[^>]*>/);
    expect(markup).toMatch(/href="\/app\/y"/);
    expect(markup).toMatch(/href="\/onboarding"/);
    expect(markup).toMatch(/<button type="submit"[^>]*>[\s\S]*Sign out/);
    expect(markup).toContain("/account/security");
    expect(html({ showSecurity: false }, "settings")).not.toContain("/account/security");
  });

  it("gives every row a 44 px target", () => {
    for (const a of (html() + html({}, "fnb") + html({}, "settings")).match(/<a [^>]*>/g) ?? [])
      expect(a).toMatch(/min-h-1[12]|min-h-20|min-h-\[100px\]|size-\[min\(2\.75rem/);
  });
});
