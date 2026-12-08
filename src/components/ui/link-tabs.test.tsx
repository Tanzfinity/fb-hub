import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LinkTabs } from "./link-tabs";

const tabs = [
  { href: "/a", label: "This property", active: true },
  { href: "/b", label: "All properties", active: false },
];

describe("LinkTabs", () => {
  it("is a named navigation list of links", () => {
    const html = renderToStaticMarkup(<LinkTabs tabs={tabs} label="Show" />);
    expect(html).toMatch(/<nav[^>]*aria-label="Show"/);
    expect(html.match(/<a /g)).toHaveLength(2);
  });

  it("marks only the active link as the current page", () => {
    const html = renderToStaticMarkup(<LinkTabs tabs={tabs} label="Show" />);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/<a [^>]*aria-current="page"[^>]*>This property/);
  });

  it("is a pill switch with 44px targets", () => {
    const html = renderToStaticMarkup(<LinkTabs tabs={tabs} label="Show" />);
    expect(html).toContain("rounded-full");
    expect(html).toContain("min-h-11");
    // The active item is turquoise with navy text (navy boards), never white text.
    expect(html).toContain("aria-[current=page]:bg-accent");
    expect(html).toContain("aria-[current=page]:text-accent-foreground");
    expect(html).not.toContain("bg-ink");
    // A 1px navy inset ring keeps the selected chip at 3:1 against the light track (WCAG 1.4.11).
    expect(html).toContain("aria-[current=page]:shadow-[inset_0_0_0_1px_var(--foreground)]");
  });
});
