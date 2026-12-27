import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { menuPagesOf } from "./menu-map";
import { MoreMenu } from "./more-menu";
import { moreSections } from "./more-sections";
import { flattenNav } from "./nav-model";
import { OWNER_MENUS, OWNER_MODEL, OWNER_SETTINGS } from "./test-menus";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/x/more" }));

const sections = moreSections({
  menus: OWNER_MENUS,
  settings: OWNER_SETTINGS,
  pages: [...flattenNav(OWNER_MODEL), ...OWNER_MENUS.flatMap(menuPagesOf)],
  settingsLabel: "Settings",
});
const html = renderToStaticMarkup(
  <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
    <MoreMenu
      sections={sections}
      label="All pages"
      searchHref="/app/x/search"
      newTab="(opens in a new tab)"
      looks={{ "/app/x/tasks": { icon: "tasks", line: "Jobs given to you" } }}
    />
  </NextIntlClientProvider>,
);

describe("MoreMenu", () => {
  it("is a named navigation landmark with a labelled box to find a page", () => {
    expect(html).toMatch(/^<nav aria-label="All pages"/);
    expect(html).toMatch(/<label[^>]*class="[^"]*\bsr-only\b[^"]*"[^>]*>Find a page<\/label>/);
    expect(html).toContain('type="search"');
  });

  it("shows each menu's name and every page as a link, in order", () => {
    const headings = [...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((m) => m[1]);
    expect(headings).toEqual(
      [...OWNER_MENUS.map((m) => m.label), "Settings"].map((l) => l.replace("&", "&amp;")),
    );
    const hrefs = [...html.matchAll(/<a [^>]*href="([^"]*)"/g)].map((m) => m[1]);
    expect(hrefs).toEqual(sections.flatMap((s) => s.items.map((i) => i.href)));
  });

  it("draws a page on a phone with its symbol and line, both only there", () => {
    const row = html.match(/<a [^>]*href="\/app\/x\/tasks".*?<\/a>/)![0];
    expect(row).toMatch(/<span aria-hidden="true" class="[^"]*\bmd:hidden\b[^"]*"><img alt=""/);
    expect(row).toMatch(/<span class="[^"]*\bmd:hidden\b[^"]*">Jobs given to you<\/span>/);
  });

  it("gives every row a target of at least 44 px and says a new tab in words", () => {
    for (const a of html.match(/<a [^>]*>/g) ?? []) expect(a).toContain("min-h-11");
    expect(html).toMatch(/<a target="_blank" rel="noopener"[^>]*href="\/help"/);
    expect(html).toContain("(opens in a new tab)");
  });
});
