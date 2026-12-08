import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Button } from "./button";

describe("Button", () => {
  it("is a pill (radius token) with a 44px phone and 40px desktop height", () => {
    const html = renderToStaticMarkup(<Button>Go</Button>);
    expect(html).toContain("rounded-(--radius-button)");
    expect(html).toContain("h-11");
    expect(html).toContain("sm:h-10");
  });

  it("has a turquoise primary with navy text, never white text on turquoise", () => {
    const primary = renderToStaticMarkup(<Button>a</Button>);
    expect(primary).toMatch(/class="[^"]*bg-accent text-accent-foreground/);
    expect(primary).not.toContain("text-white");
    // White (primary-foreground) text only inside .brand-navy, where primary is navy.
    const cls = primary.match(/class="([^"]*)"/)?.[1].split(" ") ?? [];
    expect(cls).not.toContain("text-primary-foreground");
  });

  it("keeps the navy primary on the public site (.brand-navy)", () => {
    const primary = renderToStaticMarkup(<Button>a</Button>);
    expect(primary).toContain("[.brand-navy_&amp;]:bg-primary");
    expect(primary).toContain("[.brand-navy_&amp;]:text-primary-foreground");
  });

  it("has a turquoise accent with dark text", () => {
    const accent = renderToStaticMarkup(<Button variant="accent">a</Button>);
    expect(accent).toContain("bg-accent");
    expect(accent).toContain("text-accent-foreground");
  });

  it("has a secondary pill on the card background with a navy outline", () => {
    const html = renderToStaticMarkup(<Button variant="secondary">a</Button>);
    expect(html).toContain("border-foreground");
    expect(html).toContain("bg-surface");
    expect(html).toContain("text-foreground");
  });

  it("keeps the destructive button on the danger tokens", () => {
    const html = renderToStaticMarkup(<Button variant="destructive">Delete</Button>);
    expect(html).toContain("bg-danger");
    expect(html).toContain("text-danger-foreground");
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

  it("holds an overridden height at every width when the caller repeats it at sm", () => {
    const html = renderToStaticMarkup(<Button className="h-16 sm:h-16">Go</Button>);
    expect(html).toContain("h-16");
    expect(html).toContain("sm:h-16");
    expect(html).not.toContain("h-11");
    expect(html).not.toContain("sm:h-10");
  });

  it("documents the trap: a plain height override leaves the sm:h-10 of the default size", () => {
    // tailwind-merge replaces h-11 with h-16 but keeps sm:h-10, so from 640px the button shrinks.
    // Callers that set a height on a default-size Button must also set it at sm.
    const html = renderToStaticMarkup(<Button className="h-16">Go</Button>);
    expect(html).toContain("sm:h-10");
  });

  it("assistant variant is not the primary style", () => {
    const html = renderToStaticMarkup(<Button variant="assistant">Ask</Button>);
    const cls = html.match(/class="([^"]*)"/)?.[1].split(" ") ?? [];
    expect(cls).toContain("bg-ai-surface");
    expect(cls).toContain("text-foreground");
    expect(cls).not.toContain("bg-accent");
    expect(cls).not.toContain("hover:bg-accent");
    expect(cls).not.toContain("text-accent-foreground");
    expect(cls).toContain("border-ai-edge");
  });

  it("assistant variant icon is turquoise", () => {
    const html = renderToStaticMarkup(<Button variant="assistant">Ask</Button>);
    expect(html).toContain("[&amp;_svg]:text-accent");
  });
});
