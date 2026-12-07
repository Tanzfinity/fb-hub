import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PageHeader } from "./page-header";

describe("PageHeader", () => {
  it("renders one h1 without the old size", () => {
    const html = renderToStaticMarkup(<PageHeader title="Today" />);
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).not.toContain("text-4xl");
    expect(html).not.toContain("font-extrabold");
    expect(html).toContain("font-semibold");
    expect(html).toContain("sm:text-[30px]");
  });

  it("lays out in one row from lg with wrapping actions", () => {
    const html = renderToStaticMarkup(<PageHeader title="Today" actions={<button>Add</button>} />);
    expect(html).toContain("lg:flex-row");
    expect(html).toMatch(/class="[^"]*flex-wrap[^"]*"[^>]*><button>Add/);
  });

  it("shows the eyebrow as a quiet line after the title, not a capital label above it", () => {
    const html = renderToStaticMarkup(<PageHeader title="Run" eyebrow="Bar · 07/12/2026" />);
    expect(html.indexOf("Bar · 07/12/2026")).toBeGreaterThan(html.indexOf("<h1"));
    expect(html).not.toContain('class="eyebrow"');
    expect(html).toContain("text-muted-foreground");
  });

  it("styles the back link", () => {
    const html = renderToStaticMarkup(
      <PageHeader title="Today" back={{ href: "/a", label: "Back" }} />,
    );
    expect(html).toMatch(/<a [^>]*class="[^"]*text-accent-text/);
  });
});
