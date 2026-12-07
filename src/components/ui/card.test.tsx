import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Card, CardContent, CardHeader, CardTitle } from "./card";

describe("Card", () => {
  it("has the new shape and depth", () => {
    const html = renderToStaticMarkup(<Card>x</Card>);
    expect(html).toContain("rounded-(--radius-card-phone)");
    expect(html).toContain("sm:rounded-lg");
    // Borderless in light (soft shadow only); a faint edge token keeps cards visible in dark.
    expect(html).toContain("border-(--card-edge)");
    expect(html).not.toContain("border-border");
    expect(html).toContain("shadow-card");
    expect(html).toContain('data-slot="card"');
  });

  it("renders the action after the title block in the same row", () => {
    const html = renderToStaticMarkup(
      <CardHeader action={<button>Pick</button>}>
        <CardTitle>Title</CardTitle>
      </CardHeader>,
    );
    expect(html).toContain("flex-row");
    expect(html).toContain("gap-3");
    expect(html.indexOf("Title")).toBeLessThan(html.indexOf("Pick"));
  });

  it("gives the title block a basis so a wide action wraps below it", () => {
    const html = renderToStaticMarkup(
      <CardHeader action={<button>Pick</button>}>
        <CardTitle>Title</CardTitle>
      </CardHeader>,
    );
    expect(html).toContain("basis-48");
    expect(html).toContain("flex-wrap");
  });

  it("does not add a row container without an action", () => {
    const html = renderToStaticMarkup(
      <CardHeader>
        <CardTitle>Title</CardTitle>
      </CardHeader>,
    );
    expect(html).not.toContain("flex-row");
    expect(html).toContain("p-(--card-pad)");
  });

  it("lets a page clear or trim the padding at every width", () => {
    const content = renderToStaticMarkup(<CardContent className="p-0">T</CardContent>);
    expect(content).not.toMatch(/sm:p[xb]?-/);
    expect(content).toContain("p-0");
    const header = renderToStaticMarkup(<CardHeader className="pb-2">T</CardHeader>);
    expect(header).not.toMatch(/sm:p-/);
    expect(header).toContain("pb-2");
  });

  it("styles title and content", () => {
    expect(renderToStaticMarkup(<CardTitle>T</CardTitle>)).toContain("font-extrabold");
    expect(renderToStaticMarkup(<CardContent>T</CardContent>)).toContain(
      "px-(--card-pad) pb-(--card-pad)",
    );
    expect(renderToStaticMarkup(<Card>T</Card>)).toContain("sm:[--card-pad:1.5rem]");
  });
});
