import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const links = vi.hoisted(() => [] as { scroll?: boolean }[]);
vi.mock("@/components/ui/link", () => ({
  default: ({ scroll, ...rest }: React.ComponentProps<"a"> & { scroll?: boolean }) => {
    links.push({ scroll });
    return <a {...rest} />;
  },
}));
const { LinkTabs } = await import("./link-tabs");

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

describe("the place on the page when a tab is chosen", () => {
  const scrolls = (hrefs: string[], stay?: boolean) => {
    links.length = 0;
    renderToStaticMarkup(
      <LinkTabs
        stay={stay}
        label="Show"
        tabs={hrefs.map((href, i) => ({ href, label: href, active: !i }))}
      />,
    );
    return links.map((l) => l.scroll);
  };

  it("is kept for another view of the same page", () => {
    expect(scrolls(["/hiring", "/hiring?tab=offers"])).toEqual([false, false]);
  });

  it("is the top, as usual, for another page", () => {
    expect(scrolls(["/hiring", "/surveys"])).toEqual([false, undefined]);
  });

  it("is kept for pages under one shared top", () => {
    expect(scrolls(["/hiring", "/hiring/results"], true)).toEqual([false, false]);
  });
});
