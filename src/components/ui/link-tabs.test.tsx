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

  it("is a quiet switch with 44px targets", () => {
    const html = renderToStaticMarkup(<LinkTabs tabs={tabs} label="Show" />);
    expect(html).toContain("rounded-(--radius-pick)");
    expect(html).toContain("min-h-11");
    // The chosen one has the soft tint; the solid colour is kept for the main button.
    expect(html).toContain("aria-[current=page]:bg-tint");
    expect(html).toContain("aria-[current=page]:text-tint-foreground");
    expect(html).not.toContain("aria-[current=page]:bg-primary");
    expect(html).not.toContain("bg-accent");
    expect(html).not.toContain("bg-surface-muted inline-flex");
  });
});
