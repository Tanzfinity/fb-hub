import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MenuBar, type MenuBarLabels } from "./menu-panel";
import { pinsFor } from "./pins";
import { menuWord, OWNER_MENUS, OWNER_MODEL, OWNER_SETTINGS } from "./test-menus";
import { flattenNav } from "./nav-model";

const at = vi.hoisted(() => ({ path: "/app/x/stock/waste/new" }));
vi.mock("next/navigation", () => ({ usePathname: () => at.path }));

const base = "/app/x";
const [model, menus, settings, word] = [OWNER_MODEL, OWNER_MENUS, OWNER_SETTINGS, menuWord];
const labels: MenuBarLabels = {
  bar: word("bar"),
  allPages: word("allPages"),
  menu: word("menu"),
  pinned: word("pinned"),
  settings: word("settings"),
  newTab: "(opens in a new tab)",
};
const home = { href: base, label: word("home"), icon: "home", exact: true };
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, "|")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;/g, "'")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
const render = (open?: string, pins = pinsFor(flattenNav(model), base, null)) =>
  renderToStaticMarkup(
    <MenuBar
      home={home}
      menus={menus}
      settings={settings}
      pins={pins}
      labels={labels}
      initialOpen={open}
    />,
  );

describe("the header's menus", () => {
  it("shows Home, the person's menus and All pages in order, as words without icons", () => {
    const html = render();
    expect(text(html)).toEqual([
      "Home",
      "Operations",
      "Food & Beverage",
      "Events",
      "Rooms",
      "Spa",
      "HR & Payroll",
      "Finance",
      "Safety & Compliance",
      "Reports",
      "All pages",
      "Menu",
    ]);
    expect(html).not.toContain("<svg");
  });

  it("the open page's menu has aria-current and the underline", () => {
    const button = (key: string) =>
      render().match(new RegExp(`<button[^>]*data-menu-button="${key}"[^>]*>`))?.[0] ?? "";
    expect(button("fnb")).toContain('aria-current="true"');
    expect(button("fnb")).toContain("inset_0_-3px");
    expect(button("spa")).not.toContain("aria-current");
    at.path = base;
    expect(render()).toMatch(/<a[^>]*aria-current="page"[^>]*>Home/);
    at.path = "/app/x/stock/waste/new";
  });

  it("an open menu is its columns under small headings, with the open page marked", () => {
    const html = render("fnb");
    expect(html.match(/<h3[^>]*>[^<]+/g)?.map((h) => h.replace(/<[^>]+>/, ""))).toEqual([
      "Service",
      "Menus and allergens",
      "Stock",
    ]);
    expect(html).toMatch(/<a[^>]*aria-current="page"[^>]*>Waste/);
    expect(html).toMatch(/data-menu-button="fnb"[^>]*aria-expanded="true"/);
    expect(html).toMatch(/data-menu-button="spa"[^>]*aria-expanded="false"/);
  });

  it("All pages lists 'Pinned by you' first, then every menu, then Settings", () => {
    const html = render("all-pages");
    expect(html.match(/<h2[^>]*>[^<]+/g)?.map((h) => h.replace(/<[^>]+>/, ""))).toEqual([
      "Pinned by you",
      ...menus.map((m) => m.label.replace("&", "&amp;")),
      "Settings",
    ]);
    for (const s of settings) expect(html).toContain(`href="${s.href}"`);
    expect(html).toContain("(opens in a new tab)");
  });

  it("a saved pin to /today still shows under 'Pinned by you' and opens", () => {
    const html = render("all-pages", pinsFor(flattenNav(model), base, ["today"]));
    expect(html).toContain('href="/app/x/today"');
  });

  it("below 1024 px the second row is one Menu button, opening the same pages", () => {
    const html = render("menu");
    expect(html).toMatch(/<ul[^>]*class="[^"]*max-lg:hidden/);
    expect(html).toMatch(/<div[^>]*data-header-menu-root="menu"[^>]*class="[^"]*lg:hidden/);
    expect(html).toContain("Pinned by you");
    expect(html).toContain('href="/app/x/stock/waste"');
  });
});
