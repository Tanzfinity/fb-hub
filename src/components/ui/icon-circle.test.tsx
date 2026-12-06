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

  it("is round, tinted and hides the icon", () => {
    const html = renderToStaticMarkup(<IconCircle icon={Bell} />);
    expect(html).toContain("rounded-full");
    expect(html).toContain("bg-tint");
    expect(html).toContain("text-accent-text");
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
  });

  it("uses status tones", () => {
    const html = renderToStaticMarkup(<IconCircle icon={Bell} tone="danger" />);
    expect(html).toContain("bg-danger/12");
    expect(html).toContain("text-danger");
  });
});
