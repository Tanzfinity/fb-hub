import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Button } from "./button";

describe("Button", () => {
  it("defaults to rounded-sm with a 44px phone and 40px desktop height", () => {
    const html = renderToStaticMarkup(<Button>Go</Button>);
    expect(html).toContain("rounded-sm");
    expect(html).toContain("h-11");
    expect(html).toContain("sm:h-10");
  });

  it("has an outline variant with a teal border", () => {
    const html = renderToStaticMarkup(<Button variant="outline">Go</Button>);
    expect(html).toContain("border-accent");
    expect(html).toContain("text-accent-text");
  });

  it("passes the classes to an anchor with asChild", () => {
    const html = renderToStaticMarkup(
      <Button asChild variant="outline">
        <a href="/x">Go</a>
      </Button>,
    );
    expect(html).toMatch(/^<a [^>]*class="[^"]*border-accent/);
  });

  it("keeps the disabled styling", () => {
    expect(renderToStaticMarkup(<Button disabled>Go</Button>)).toContain("disabled:opacity-50");
  });

  it("keeps every size", () => {
    expect(renderToStaticMarkup(<Button size="sm">a</Button>)).toContain("h-9");
    expect(renderToStaticMarkup(<Button size="lg">a</Button>)).toContain("h-12");
    expect(renderToStaticMarkup(<Button size="icon">a</Button>)).toContain("sm:size-10");
  });
});
