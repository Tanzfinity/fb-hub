import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PhoneTabBar } from "./phone-bar";
import type { NavItem } from "./nav-link";

const path = vi.hoisted(() => ({ current: "/app/x/approvals" }));
vi.mock("next/navigation", () => ({ usePathname: () => path.current }));
vi.mock("@/app/(auth)/actions", () => ({ signOut: async () => {} }));
vi.mock("next-intl", () => ({ useTranslations: () => (k: string) => k }));

const tabs: NavItem[] = [
  { href: "/app/x", label: "Overview", icon: "home", exact: true },
  { href: "/app/x/today", label: "Briefing", icon: "briefings" },
  { href: "/app/x/tasks", label: "Tasks", icon: "tasks" },
  { href: "/app/x/approvals", label: "Approvals", icon: "approvals", badge: 13 },
  { href: "/app/x/more", label: "More", icon: "more" },
];
const html = (at: string) => {
  path.current = at;
  return renderToStaticMarkup(<PhoneTabBar tabs={tabs} label="Main" />);
};
const links = (markup: string) => markup.match(/<a [^>]*>/g) ?? [];

describe("PhoneTabBar", () => {
  it("is a named navigation landmark with one link per tab, in order", () => {
    const markup = html("/app/x/approvals");
    expect(markup).toMatch(/^<nav [^>]*aria-label="Main"/);
    expect(markup).toContain("data-bottom-bar");
    expect(links(markup).map((a) => a.match(/href="([^"]*)"/)?.[1])).toEqual(
      tabs.map((t) => t.href),
    );
  });

  it("only shows below 768 px and never prints", () => {
    expect(html("/app/x").match(/^<nav [^>]*class="([^"]*)"/)?.[1]).toMatch(
      /(^|\s)md:hidden(\s|$).*print:hidden|print:hidden.*md:hidden/,
    );
  });

  it("gives every tab a target of at least 44 px", () => {
    for (const a of links(html("/app/x"))) {
      expect(a).toContain("min-h-11");
      expect(a).toContain("min-w-11");
    }
  });

  it("is one floating glass capsule with the current tab in a glass pill", () => {
    const bar = html("/app/x/approvals");
    expect(bar.match(/^<nav [^>]*class="([^"]*)"/)?.[1]).toMatch(/\bphone-glass\b/);
    // One backdrop-filter layer only: the bar. The tabs are plain tints on it.
    expect(bar.match(/class="[^"]*\bphone-glass\b(?!-)/g)).toHaveLength(1);
    const current = links(bar).filter((a) => a.includes("aria-current"));
    expect(current).toHaveLength(1);
    expect(current[0]).toContain('href="/app/x/approvals"');
    expect(links(bar).filter((a) => a.includes("phone-glass-pill"))).toEqual(current);
  });

  it("marks More as the page itself on /more", () => {
    const current = links(html("/app/x/more")).filter((a) => a.includes("aria-current"));
    expect(current).toHaveLength(1);
    expect(current[0]).toContain('href="/app/x/more"');
    expect(current[0]).toContain('aria-current="page"');
  });

  it("lights More as the section (not the page) on a page without a tab", () => {
    const current = links(html("/app/x/rota")).filter((a) => a.includes("aria-current"));
    expect(current).toHaveLength(1);
    expect(current[0]).toContain('href="/app/x/more"');
    expect(current[0]).toContain('aria-current="true"');
    expect(current[0]).toContain("phone-glass-pill");
  });

  it("lights nothing outside the workspace", () => {
    expect(html("/account/security")).not.toContain("aria-current");
  });

  it("keeps the approvals count, as a pill and in words", () => {
    const markup = html("/app/x");
    expect(markup).toMatch(/<span aria-hidden="true" class="[^"]*bg-danger-solid[^"]*">13<\/span>/);
    expect(markup).toContain('<span class="sr-only"> (13)</span>');
  });

  it("a manager's tabs look like the staff ones, and Menu opens its sheet (still a link without JavaScript)", () => {
    path.current = "/app/x/approvals";
    const markup = renderToStaticMarkup(
      <PhoneTabBar
        tabs={tabs}
        label="Main"
        menu={{
          menus: [],
          allPages: { href: "/app/x/more", label: "All pages", icon: "more" },
          settings: [],
          name: "Alex Taylor",
          roleLine: "Owner · Oakmere",
          profileHref: "/app/x/me",
          showSecurity: false,
          organisations: [{ id: "o1", name: "Oakmere", slug: "x" }],
          currentOrgId: "o1",
          labels: {
            title: "Menu",
            back: "Back to menu",
            settings: "Settings",
            profile: "My details",
            account: "Account",
            theme: "Theme",
            security: "Security",
            legal: "Legal",
            newTab: "(new tab)",
            switchBusiness: "Switch business",
            newBusiness: "New business",
            signOut: "Sign out",
          },
        }}
      />,
    );
    const bar = markup.slice(0, markup.indexOf("<section"));
    expect(bar.match(/<svg/g)).toHaveLength(tabs.length);
    expect(bar.match(/^<nav [^>]*>/)?.[0]).toBe(html("/app/x").match(/^<nav [^>]*>/)?.[0]);
    expect(bar).toMatch(/<span aria-hidden="true" class="[^"]*bg-danger-solid[^"]*">13<\/span>/);
    expect(bar).toContain('<span class="sr-only"> (13)</span>');
    const current = links(bar).filter((a) => a.includes("aria-current"));
    expect(current).toHaveLength(1);
    expect(current[0]).toContain("phone-glass-pill");
    for (const a of links(bar)) expect(a).toContain("min-h-11");
    const last = bar.match(/<a [^>]*href="\/app\/x\/more"[^>]*>/)?.[0] ?? "";
    expect(last).toContain('aria-expanded="false"');
    const id = last.match(/aria-controls="([^"]+)"/)?.[1];
    expect(markup).toMatch(new RegExp(`<section [^>]*id="${id}"`));
    // Without the menu (staff) there is no panel.
    expect(html("/app/x")).not.toContain("<section");
  });
});
