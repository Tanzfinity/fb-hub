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

  it("is word tabs: 46px to tap, a line under the open one, no filled pill", () => {
    const html = renderToStaticMarkup(<LinkTabs tabs={tabs} label="Show" />);
    expect(html).toContain("min-h-[46px]");
    expect(html.match(/inset_0_-3px_var\(--accent-text\)/g)).toHaveLength(1);
    expect(html).not.toContain("bg-");
  });
});
