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
    // Option A (owner, 12/12/2026): the selected tab is navy with white text; blue is kept for
    // the main button. No grey track around them, never turquoise.
    expect(html).toContain("aria-[current=page]:bg-ink");
    expect(html).toContain("aria-[current=page]:text-ink-foreground");
    expect(html).not.toContain("aria-[current=page]:bg-primary");
    expect(html).not.toContain("bg-accent");
    expect(html).not.toContain("bg-surface-muted inline-flex");
  });
});
