import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { SeeMoreLink } from "./see-more-link";

function render(ui: ReactElement) {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("SeeMoreLink", () => {
  it("counts the rows not shown: 105 in all, 3 shown → See more (102)", () => {
    const html = render(<SeeMoreLink href="/app/x/tasks" total={105} shown={3} />);
    expect(html).toContain("See more (102)");
    expect(html).toMatch(/<a [^>]*href="\/app\/x\/tasks"/);
  });

  it("renders nothing when every row is already shown", () => {
    expect(render(<SeeMoreLink href="/a" total={3} shown={3} />)).toBe("");
    expect(render(<SeeMoreLink href="/a" total={0} shown={0} />)).toBe("");
  });

  it("is a 44px tap target in the link colour", () => {
    const html = render(<SeeMoreLink href="/a" total={5} shown={3} />);
    expect(html).toMatch(/<a [^>]*class="[^"]*\bmin-h-11\b/);
    expect(html).toMatch(/<a [^>]*class="[^"]*\btext-accent-text\b/);
  });

  it("takes extra classes, so a list can show one count on phones and another from 768 px", () => {
    const html = render(<SeeMoreLink href="/a" total={5} shown={2} className="md:hidden" />);
    expect(html).toMatch(/<a [^>]*class="[^"]*\bmd:hidden\b/);
  });
});
