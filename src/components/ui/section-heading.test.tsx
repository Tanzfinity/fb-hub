import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SectionHeading } from "./section-heading";

describe("SectionHeading", () => {
  it("is an h2 at the strip size of the pictures, bold", () => {
    const html = renderToStaticMarkup(<SectionHeading id="s-title" title="Open items" />);
    expect(html).toMatch(/<h2[^>]*id="s-title"/);
    expect(html).toMatch(/<h2[^>]*class="[^"]*text-\[17px\][^"]*font-bold/);
    expect(html).not.toContain("font-extrabold");
  });

  it("shows a quiet count, including 0, and none without a count", () => {
    expect(renderToStaticMarkup(<SectionHeading title="Leave" count={0} />)).toMatch(
      /text-muted-foreground[^"]*"[^>]*>0</,
    );
    expect(renderToStaticMarkup(<SectionHeading title="Leave" />)).not.toContain("tabular-nums");
  });

  it("renders the description and the action outside the heading", () => {
    const html = renderToStaticMarkup(
      <SectionHeading title="T" description="Why it matters" action={<a href="/x">All</a>} />,
    );
    expect(html).toMatch(/<\/h2><p[^>]*text-muted-foreground[^>]*>Why it matters<\/p>/);
    expect(html.indexOf('href="/x"')).toBeGreaterThan(html.indexOf("</h2>"));
  });
});
