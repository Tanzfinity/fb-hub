import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { flattenNav } from "./nav-model";
import { MoreMenu } from "./more-menu";
import { moreSections } from "./more-sections";
import { buildNavFixture, NAV_FIXTURES } from "./test-nav-model";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/x/more" }));

const LABELS = messages.app.nav.groups;
const render = (fixture: keyof typeof NAV_FIXTURES) => {
  const model = buildNavFixture(NAV_FIXTURES[fixture], LABELS);
  const html = renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      <MoreMenu
        sections={moreSections(model, LABELS)}
        label="More"
        searchHref="/app/x/search"
        newTab="(opens in a new tab)"
      />
    </NextIntlClientProvider>,
  );
  return { model, html };
};

describe("MoreMenu", () => {
  it("is a named navigation landmark with a labelled box to find a page", () => {
    const { html } = render("(a) everything on, owner");
    expect(html).toMatch(/^<nav aria-label="More"/);
    expect(html).toMatch(/<label[^>]*class="[^"]*\bsr-only\b[^"]*"[^>]*>Find a page<\/label>/);
    expect(html).toContain('type="search"');
  });

  it("shows the group headings in menu order and every page as a link", () => {
    const { model, html } = render("(a) everything on, owner");
    const headings = [...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((m) => m[1]);
    expect(headings).toEqual([
      "Daily Briefing",
      "Operations",
      "Food &amp; Beverage",
      "People &amp; Workforce",
      "Safety &amp; Compliance",
      "Maintenance &amp; Facilities",
      "Intelligence &amp; Reports",
    ]);
    const hrefs = [...html.matchAll(/<a [^>]*href="([^"]*)"/g)].map((m) => m[1]);
    expect(hrefs).toEqual(flattenNav(model, { includeExternal: true }).map((i) => i.href));
  });

  it("gives every row a target of at least 44 px and says counts and new tabs in words", () => {
    const { html } = render("(a) everything on, owner");
    for (const a of html.match(/<a [^>]*>/g) ?? []) expect(a).toContain("min-h-14");
    expect(html).toContain('<span class="sr-only"> (13)</span>');
    expect(html).toMatch(/<span aria-hidden="true" class="[^"]*bg-ink[^"]*">13<\/span>/);
    expect(html).toMatch(/<a target="_blank" rel="noopener"[^>]*href="\/help"/);
    expect(html).toContain("(opens in a new tab)");
  });

  it("keeps a one-page group under its heading", () => {
    const { html } = render("(c) events on, no events permission");
    expect(html).toMatch(
      /<h2[^>]*>Daily Briefing<\/h2><ul[^>]*><li><a [^>]*href="\/app\/x\/today"/,
    );
  });
});
