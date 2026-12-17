import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PhoneContext, PhoneHeader } from "./phone-header";

const header = () =>
  renderToStaticMarkup(
    <PhoneHeader
      home="/app/x"
      search={{ href: "/app/x/search", label: "Search" }}
      notifications={{ href: "/app/x/notifications", label: "Notifications", count: 2 }}
      account={<button type="button">AT</button>}
    />,
  );

describe("PhoneHeader (landing style band, board APP5)", () => {
  it("is the blue-to-teal band, only below 768 px, never printed", () => {
    const tag = header().match(/^<header [^>]*>/)?.[0] ?? "";
    const cls = tag.match(/class="([^"]*)"/)?.[1] ?? "";
    expect(tag).toContain("data-band");
    expect(cls).toContain("bg-(image:--band)");
    expect(cls).not.toContain("bg-surface");
    expect(cls).toMatch(/\bmd:hidden\b/);
    expect(cls).toMatch(/\bprint:hidden\b/);
  });

  it("has no Regulatory button: Regulatory is in the Safety & Compliance menu (17/12/2026)", () => {
    expect(header()).not.toContain("/app/x/regulatory");
  });

  it("gives search and notifications round outlined band buttons", () => {
    for (const path of ["search", "notifications"]) {
      const a = header().match(new RegExp(`<a [^>]*href="/app/x/${path}"[^>]*>`))?.[0] ?? "";
      expect(a).toContain("band-control");
      expect(a).not.toContain("glass-");
    }
  });
});

describe("PhoneContext", () => {
  it("is a light strip under the header", () => {
    const html = renderToStaticMarkup(<PhoneContext>x</PhoneContext>);
    expect(html).toContain("bg-surface");
    expect(html).not.toContain("bg-sidebar");
  });
});
