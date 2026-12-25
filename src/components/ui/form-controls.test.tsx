import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Input, Label, Select, Textarea } from "./form-controls";

describe("form controls", () => {
  it("Input is rounded-sm and 44px high", () => {
    const html = renderToStaticMarkup(<Input />);
    expect(html).toContain("rounded-sm");
    expect(html).toContain("h-11");
  });

  it("Input uses 16px text on phones and a stronger error border", () => {
    const html = renderToStaticMarkup(<Input />);
    expect(html).toContain("text-base");
    expect(html).toContain("sm:text-[15px]");
    expect(html).toContain("aria-invalid:border-2");
  });

  it("Select is rounded-sm and 44px high", () => {
    const html = renderToStaticMarkup(<Select />);
    expect(html).toContain("rounded-sm");
    expect(html).toContain("h-11");
  });

  it("keeps 16px text on phones for every field, so iOS does not zoom", () => {
    for (const html of [renderToStaticMarkup(<Select />), renderToStaticMarkup(<Textarea />)]) {
      expect(html).toContain("text-base");
      expect(html).toContain("sm:text-[15px]");
    }
  });

  it("labels are 13px semibold (navy boards)", () => {
    const html = renderToStaticMarkup(<Label>Name</Label>);
    expect(html).toContain("text-[13px]");
    expect(html).toContain("font-semibold");
  });
});

describe("the drop-down arrow", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  const rule = css.match(/\n  \.select-arrow \{([\s\S]*?)\n  \}/)?.[1] ?? "";

  it("Select carries the class the stylesheet draws the arrow with", () => {
    const classes = renderToStaticMarkup(<Select className="w-auto" />).match(
      /class="([^"]*)"/,
    )![1];
    expect(classes.split(" ")).toContain("select-arrow");
    expect(rule).toContain("background-image: var(--select-arrow)");
    const svg = decodeURIComponent(rule.match(/url\("data:image\/svg\+xml,([^"]*)"\)/)![1]);
    expect(svg).toMatch(
      /^<svg xmlns='http:\/\/www\.w3\.org\/2000\/svg'.*<path d='[^']+'\/><\/svg>$/,
    );
    // No picture written as a class name: one with spaces is cut into pieces and never drawn.
    expect(classes).not.toContain("url(");
  });

  it("the browser draws its own arrow in forced colours", () => {
    expect(css).toMatch(/forced-colors: active\) \{\s*\.select-arrow \{\s*appearance: auto;/);
  });
});
