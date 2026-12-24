import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PageHeader } from "./page-header";

// The "?" panel has its own tests (page-help.test.tsx); here it stands in as a marker.
vi.mock("@/components/help/page-help", () => ({ PageHelp: () => <span data-page-help-stub /> }));

describe("PageHeader", () => {
  it("shows one title, one line and its actions, with no hero panel", () => {
    const html = renderToStaticMarkup(
      <PageHeader title="Good morning, Alex" description="Jobs due today" actions={<b>Add</b>} />,
    );
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toMatch(/<h1[^>]*>Good morning, Alex<\/h1>/);
    expect(html.match(/<p/g)).toHaveLength(1);
    expect(html).toContain("<b>Add</b></div><span data-page-help-stub");
    expect(html).not.toMatch(/hero-wash|gradient|shadow-card|uppercase/);
  });

  it("keeps the title readable beside many buttons: they wrap, it does not shrink", () => {
    const html = renderToStaticMarkup(<PageHeader title="Function sheet" actions={<b>x</b>} />);
    expect(html).toMatch(/class="[^"]*flex-wrap [^"]*lg:max-w-\[60%\][^"]*"><b>x/);
    expect(html).not.toContain("nowrap");
  });

  it("puts the way back above the title, 44 px tall", () => {
    const html = renderToStaticMarkup(
      <PageHeader title="Run" eyebrow="Bar, 07/12/2026" back={{ href: "/a", label: "Back" }} />,
    );
    expect(html).toMatch(/<a [^>]*min-h-11/);
    expect(html.indexOf("<a ")).toBeLessThan(html.indexOf("<h1"));
    expect(html.indexOf("Bar, 07/12/2026")).toBeGreaterThan(html.indexOf("<h1"));
  });

  it("keeps the help button when there are no actions", () => {
    expect(renderToStaticMarkup(<PageHeader title="Tasks" />)).toContain("data-page-help-stub");
  });
});
