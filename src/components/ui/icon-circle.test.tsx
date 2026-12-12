import { renderToStaticMarkup } from "react-dom/server";
import { Bell } from "lucide-react";
import { describe, expect, it } from "vitest";
import { IconCircle } from "./icon-circle";

describe("IconCircle", () => {
  it("maps sizes", () => {
    expect(renderToStaticMarkup(<IconCircle icon={Bell} size="sm" />)).toContain("size-[34px]");
    expect(renderToStaticMarkup(<IconCircle icon={Bell} />)).toContain("size-11");
    expect(renderToStaticMarkup(<IconCircle icon={Bell} size="lg" />)).toContain("size-[52px]");
  });

  it("is a rounded square, tinted and hides the icon", () => {
    const html = renderToStaticMarkup(<IconCircle icon={Bell} />);
    // FINAL boards: a rounded square, not a circle.
    expect(html).toContain("rounded-[10px]");
    expect(html).not.toContain("rounded-full");
    expect(html).toContain("bg-tint");
    expect(html).toContain("text-accent-text");
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
  });

  it("uses the board tint pairs for good, warning and neutral", () => {
    expect(renderToStaticMarkup(<IconCircle icon={Bell} tone="success" />)).toContain(
      "bg-success-tint",
    );
    expect(renderToStaticMarkup(<IconCircle icon={Bell} tone="warning" />)).toContain(
      "bg-warning-tint",
    );
    const neutral = renderToStaticMarkup(<IconCircle icon={Bell} tone="neutral" />);
    expect(neutral).toContain("bg-neutral-tint");
    expect(neutral).toContain("text-neutral-foreground");
  });

  it("uses status tones", () => {
    const html = renderToStaticMarkup(<IconCircle icon={Bell} tone="danger" />);
    expect(html).toContain("bg-danger-tint");
    expect(html).toContain("text-danger");
  });
});

describe("IconCircle area tone", () => {
  it("uses the surrounding area's soft tint and ink (area dashboards)", () => {
    const html = renderToStaticMarkup(<IconCircle icon={Bell} tone="area" />);
    expect(html).toContain("bg-(--area-soft)");
    expect(html).toContain("text-(--area-ink)");
  });
});
