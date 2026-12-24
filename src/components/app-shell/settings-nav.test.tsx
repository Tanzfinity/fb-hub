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
  it("marks the current section as a bold word with a line under it (the section-tab style)", () => {
    const current = link("People");
    expect(current).toContain('aria-current="page"');
    expect(current).toContain("shadow-[inset_0_-3px_var(--accent-text)]");
    expect(html).not.toContain("bg-ink");
  });

  it("other sections are plain words, 44px tall on phones", () => {
    for (const label of ["Business", "Roles"]) {
      const other = link(label);
      expect(other).not.toContain("aria-current");
      expect(other).toContain("h-11");
    }
  });

  it("keeps the focus ring inside the scrolling strip, which clips what sticks out", () => {
    expect(link("People")).toContain("focus-visible:outline-offset-[-3px]");
  });
});
