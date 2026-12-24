import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Logo, LogoMark } from "./logo";

const hubClass = (html: string) => /<span class="([^"]*)">Hub<\/span>/.exec(html)?.[1];

describe("Logo", () => {
  it("draws the three-leaf mark, decorative and in the logo colours", () => {
    const html = renderToStaticMarkup(<LogoMark />);
    expect(html).toContain('aria-hidden="true"');
    expect(html.match(/<path/g)).toHaveLength(3);
    expect(html).toContain("fill-logo-leaf-deep");
    expect(html).toContain("fill-logo-leaf");
  });

  it("uses the readable teal for Hub on light pages", () => {
    expect(hubClass(renderToStaticMarkup(<Logo />))).toBe("text-logo-hub");
  });

  it("uses the bright turquoise for Hub on navy, keeping the standard size outside the app", () => {
    const onDark = renderToStaticMarkup(<Logo tone="onDark" />);
    expect(hubClass(onDark)).toBe("text-logo-hub-bright");
    expect(onDark).toContain("text-xl");
    const sidebar = renderToStaticMarkup(<Logo tone="sidebar" />);
    expect(hubClass(sidebar)).toBe("text-logo-hub-bright");
    expect(sidebar).toContain("text-2xl");
  });
});
