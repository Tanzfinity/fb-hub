import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PhoneTabBar } from "./phone-bar";
import type { NavItem } from "./nav-link";

const path = vi.hoisted(() => ({ current: "/app/x/approvals" }));
vi.mock("next/navigation", () => ({ usePathname: () => path.current }));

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

  it("is a crystal-glass navy bar with the current tab lit in the sidebar's active colour", () => {
    const bar = html("/app/x/approvals");
    expect(bar).toContain("crystal-glass");
    expect(bar).toContain("bg-sidebar");
    expect(bar).not.toContain("bg-surface");
  });

  it("lights the current tab with the sidebar's active colour and its own foreground", () => {
    const current = links(html("/app/x/approvals")).filter((a) => a.includes("aria-current"));
    expect(current).toHaveLength(1);
    expect(current[0]).toContain('href="/app/x/approvals"');
    expect(current[0]).toContain("bg-sidebar-active");
    expect(current[0]).toContain("text-sidebar-active-foreground");
    expect(current[0]).not.toContain("bg-hero");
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
    expect(current[0]).toContain("bg-sidebar-active");
  });

  it("lights nothing outside the workspace", () => {
    expect(html("/account/security")).not.toContain("aria-current");
  });

  it("keeps the approvals count, as a pill and in words", () => {
    const markup = html("/app/x");
    expect(markup).toMatch(/<span aria-hidden="true" class="[^"]*bg-danger-solid[^"]*">13<\/span>/);
    expect(markup).toContain('<span class="sr-only"> (13)</span>');
  });
});
