import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Button } from "./button";

describe("Button", () => {
  it("is a pill (radius token) with a 44px phone and 40px desktop height", () => {
    const html = renderToStaticMarkup(<Button>Go</Button>);
    expect(html).toContain("rounded-(--radius-button)");
    expect(html).toContain("h-11");
    expect(html).toContain("sm:h-(--button-h)");
  });

  it("has a solid deep-teal main action with the glass rim and shadow (landing style)", () => {
    const primary = renderToStaticMarkup(<Button>a</Button>);
    const cls = primary.match(/class="([^"]*)"/)?.[1].split(" ") ?? [];
    expect(cls).toEqual(
      expect.arrayContaining(["bg-cta", "text-cta-foreground", "hover:bg-cta-hover", "glass-rim"]),
    );
    expect(cls).not.toContain("bg-primary");
    expect(cls).not.toContain("glass-tint");
    expect(cls).not.toContain("bg-accent");
    expect(primary).not.toContain("text-white");
  });

  it("has the same solid accent, so every page's main button is one colour", () => {
    const cls = renderToStaticMarkup(<Button variant="accent">a</Button>)
      .match(/class="([^"]*)"/)?.[1]
      .split(" ");
    expect(cls).toEqual(expect.arrayContaining(["bg-cta", "text-cta-foreground", "glass-rim"]));
    expect(cls).not.toContain("glass-tint");
    expect(cls).not.toContain("bg-accent");
  });

  it("has a tinted-glass ink button (pale navy)", () => {
    const cls = renderToStaticMarkup(<Button variant="ink">a</Button>)
      .match(/class="([^"]*)"/)?.[1]
      .split(" ");
    expect(cls).toEqual(expect.arrayContaining(["glass-tint", "tint-ink"]));
    expect(cls).not.toContain("bg-ink");
  });

  it("has a clear-glass secondary pill with navy text", () => {
    const html = renderToStaticMarkup(<Button variant="secondary">a</Button>);
    expect(html).toContain("glass-button");
    expect(html).toContain("text-foreground");
  });

  it("has a tinted-glass destructive button (pale red, dark red text)", () => {
    const cls = renderToStaticMarkup(<Button variant="destructive">Delete</Button>)
      .match(/class="([^"]*)"/)?.[1]
      .split(" ");
    expect(cls).toEqual(expect.arrayContaining(["glass-tint", "tint-danger"]));
    expect(cls).not.toContain("bg-danger");
    expect(cls).not.toContain("text-danger-foreground");
  });

  it("has an outline variant: clear glass with teal text", () => {
    const html = renderToStaticMarkup(<Button variant="outline">Go</Button>);
    expect(html).toContain("glass-button");
    expect(html).toContain("text-accent-text");
  });

  it("passes the classes to an anchor with asChild", () => {
    const html = renderToStaticMarkup(
      <Button asChild variant="outline">
        <a href="/x">Go</a>
      </Button>,
    );
    expect(html).toMatch(/^<a [^>]*class="[^"]*glass-button/);
  });

  it("keeps the disabled styling", () => {
    expect(renderToStaticMarkup(<Button disabled>Go</Button>)).toContain("disabled:opacity-50");
  });

  it("keeps every size", () => {
    expect(renderToStaticMarkup(<Button size="sm">a</Button>)).toContain("sm:h-(--button-h-sm)");
  });

  it("gives a small button a 44px tap target on phones and 36px from 640px (L9 phone pass)", () => {
    const html = renderToStaticMarkup(<Button size="sm">a</Button>);
    expect(html).toMatch(/(^|[\s"])h-11(\s|")/);
    expect(html).toContain("sm:h-(--button-h-sm)");
    expect(renderToStaticMarkup(<Button size="lg">a</Button>)).toContain("h-12");
    expect(renderToStaticMarkup(<Button size="icon">a</Button>)).toContain("sm:size-(--button-h)");
  });

  it("holds an overridden height at every width when the caller repeats it at sm", () => {
    const html = renderToStaticMarkup(<Button className="h-16 sm:h-16">Go</Button>);
    expect(html).toContain("h-16");
    expect(html).toContain("sm:h-16");
    expect(html).not.toContain("h-11");
    expect(html).not.toContain("sm:h-(--button-h)");
  });

  it("documents the trap: a plain height override leaves the sm:h-10 of the default size", () => {
    // tailwind-merge replaces h-11 with h-16 but keeps sm:h-10, so from 640px the button shrinks.
    // Callers that set a height on a default-size Button must also set it at sm.
    const html = renderToStaticMarkup(<Button className="h-16">Go</Button>);
    expect(html).toContain("sm:h-(--button-h)");
  });

  it("assistant variant is not the primary style", () => {
    const html = renderToStaticMarkup(<Button variant="assistant">Ask</Button>);
    const cls = html.match(/class="([^"]*)"/)?.[1].split(" ") ?? [];
    expect(cls).toContain("glass-button");
    expect(cls).toContain("text-foreground");
    expect(cls).not.toContain("bg-accent");
    expect(cls).not.toContain("hover:bg-accent");
    expect(cls).not.toContain("text-accent-foreground");
  });

  it("assistant variant icon is turquoise", () => {
    const html = renderToStaticMarkup(<Button variant="assistant">Ask</Button>);
    expect(html).toContain("[&amp;_svg]:text-accent");
  });

  describe("crystal-clear iPhone-style look (owner, 12/12/2026)", () => {
    const cls = (variant: Parameters<typeof Button>[0]["variant"]) =>
      renderToStaticMarkup(<Button variant={variant}>a</Button>)
        .match(/class="([^"]*)"/)?.[1]
        .split(" ") ?? [];

    it.each(["secondary", "outline", "assistant", "inverse"] as const)(
      "%s is clear glass with a soft shadow",
      (variant) => expect(cls(variant)).toContain("glass-button"),
    );

    it.each(["ink", "destructive"] as const)(
      "%s is tinted glass (owner, 12/12/2026), not clear glass or a solid fill (primary and accent are solid blue since Option A)",
      (variant) => {
        expect(cls(variant)).toContain("glass-tint");
        expect(cls(variant)).not.toContain("glass-button");
        expect(cls(variant)).not.toContain("glass-rim");
      },
    );

    it("leaves text-like buttons (ghost, link) plain", () => {
      expect(cls("ghost")).not.toContain("glass-button");
      expect(cls("link")).not.toContain("glass-button");
    });

    it("gives the destructive button the red tint", () => {
      expect(cls("destructive")).toContain("tint-danger");
    });
  });
});
