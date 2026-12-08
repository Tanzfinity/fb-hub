import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SettingsNav } from "./settings-nav";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/x/settings/people/abc" }));

const html = renderToStaticMarkup(
  <SettingsNav
    label="Settings"
    items={[
      { href: "/app/x/settings", label: "Business", exact: true },
      { href: "/app/x/settings/people", label: "People" },
      { href: "/app/x/settings/roles", label: "Roles" },
    ]}
  />,
);
const link = (label: string) => html.match(new RegExp(`<a[^>]*>${label}</a>`))?.[0] ?? "";

describe("SettingsNav", () => {
  it("marks the current section as a turquoise pill with navy text (the section-tab style, not ink)", () => {
    const current = link("People");
    expect(current).toContain('aria-current="page"');
    expect(current).toContain("bg-hero");
    expect(current).toContain("text-hero-foreground");
    expect(current).toContain("rounded-full");
    expect(html).not.toContain("bg-ink");
  });

  it("other sections are plain pills, 44px tall on phones", () => {
    for (const label of ["Business", "Roles"]) {
      const other = link(label);
      expect(other).not.toContain("aria-current");
      expect(other).toContain("rounded-full");
      expect(other).toContain("h-11");
    }
  });
});
