import { renderToStaticMarkup } from "react-dom/server";
import { Inbox } from "lucide-react";
import { describe, expect, it } from "vitest";
import { SectionHeading } from "./section-heading";

describe("SectionHeading", () => {
  it("is an h2 at the card-title size, semibold (not the old extra-bold)", () => {
    const html = renderToStaticMarkup(<SectionHeading id="s-title" title="Open items" />);
    expect(html).toMatch(/<h2[^>]*id="s-title"/);
    expect(html).toMatch(/<h2[^>]*class="[^"]*text-lg[^"]*font-semibold/);
    expect(html).not.toContain("font-extrabold");
  });

  it("shows a count pill, including 0, and none without a count", () => {
    expect(renderToStaticMarkup(<SectionHeading title="Leave" count={0} />)).toMatch(
      /bg-neutral-tint[^"]*"[^>]*>0</,
    );
    expect(renderToStaticMarkup(<SectionHeading title="Leave" />)).not.toContain("bg-neutral-tint");
  });

  it("puts a decorative tinted icon inside the heading", () => {
    const html = renderToStaticMarkup(
      <SectionHeading title="Approvals" icon={Inbox} iconTone="warning" />,
    );
    expect(html).toMatch(/<h2[^>]*>[\s\S]*bg-warning-tint[\s\S]*<svg[^>]*aria-hidden="true"/);
  });

  it("renders the description and the action outside the heading", () => {
    const html = renderToStaticMarkup(
      <SectionHeading title="T" description="Why it matters" action={<a href="/x">All</a>} />,
    );
    expect(html).toMatch(/<\/h2><p[^>]*text-muted-foreground[^>]*>Why it matters<\/p>/);
    expect(html.indexOf('href="/x"')).toBeGreaterThan(html.indexOf("</h2>"));
  });
});
