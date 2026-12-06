import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PageHeader } from "./page-header";

describe("PageHeader", () => {
  it("renders one h1 without the old size", () => {
    const html = renderToStaticMarkup(<PageHeader title="Today" />);
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).not.toContain("text-4xl");
    expect(html).toContain("font-bold");
  });

  it("lays out in one row from lg with wrapping actions", () => {
    const html = renderToStaticMarkup(<PageHeader title="Today" actions={<button>Add</button>} />);
    expect(html).toContain("lg:flex-row");
    expect(html).toMatch(/class="[^"]*flex-wrap[^"]*"[^>]*><button>Add/);
  });

  it("styles the back link", () => {
    const html = renderToStaticMarkup(
      <PageHeader title="Today" back={{ href: "/a", label: "Back" }} />,
    );
    expect(html).toMatch(/<a [^>]*class="[^"]*text-accent-text/);
  });
});
