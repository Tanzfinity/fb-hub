import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FeatureCard } from "./feature-card";

describe("FeatureCard", () => {
  it("is a section with its title as a heading and the children after it", () => {
    const html = renderToStaticMarkup(
      <FeatureCard title="People">
        <p>12 on shift</p>
      </FeatureCard>,
    );
    expect(html).toMatch(/^<section /);
    expect(html).toMatch(/<h2[^>]*>People<\/h2>/);
    expect(html.indexOf("People")).toBeLessThan(html.indexOf("12 on shift"));
  });

  it("carries the chosen gradient strip (1 by default)", () => {
    expect(renderToStaticMarkup(<FeatureCard title="A">x</FeatureCard>)).toContain(
      'data-strip="1"',
    );
    const html = renderToStaticMarkup(
      <FeatureCard title="A" strip={3}>
        x
      </FeatureCard>,
    );
    expect(html).toContain('data-strip="3"');
    expect(html).toContain("before:bg-(image:--strip-3)");
  });

  it("puts the icon in a gradient disc, hidden from screen readers", () => {
    const html = renderToStaticMarkup(
      <FeatureCard title="A" icon={<svg data-i />}>
        x
      </FeatureCard>,
    );
    expect(html).toMatch(/<span aria-hidden="true"[^>]*bg-\(image:--icon-disc\)[^>]*><svg data-i/);
  });
});
