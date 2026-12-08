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

  it("leaves room for the 3px focus outline inside the scrolling strip", () => {
    // The nav scrolls sideways, which also clips vertically: 1.5 (6px) covers the 3px outline
    // plus its 2px offset (globals.css :focus-visible).
    expect(html).toMatch(/<ul class="[^"]*\bpy-1\.5\b/);
    expect(html).toMatch(/<nav[^>]*class="[^"]*\bsm:px-1\.5\b/);
  });

  it("the current pill's focus outline uses the text colour, not the turquoise of its fill", () => {
    expect(link("People")).toContain("focus-visible:outline-foreground");
  });
});
