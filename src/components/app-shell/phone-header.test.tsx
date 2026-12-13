import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PhoneContext, PhoneHeader } from "./phone-header";

const header = (regulatory: boolean) =>
  renderToStaticMarkup(
    <PhoneHeader
      home="/app/x"
      search={{ href: "/app/x/search", label: "Search" }}
      notifications={{ href: "/app/x/notifications", label: "Notifications", count: 2 }}
      regulatory={
        regulatory
          ? {
              href: "/app/x/regulatory",
              label: "Regulatory Intelligence",
              countLabel: ", {count} to review",
              count: Promise.resolve(3),
            }
          : null
      }
      account={<button type="button">AT</button>}
    />,
  );

describe("PhoneHeader (landing style band, board APP5)", () => {
  it("is the blue-to-teal band, only below 768 px, never printed", () => {
    const tag = header(true).match(/^<header [^>]*>/)?.[0] ?? "";
    const cls = tag.match(/class="([^"]*)"/)?.[1] ?? "";
    expect(tag).toContain("data-band");
    expect(cls).toContain("bg-(image:--band)");
    expect(cls).not.toContain("bg-surface");
    expect(cls).toMatch(/\bmd:hidden\b/);
    expect(cls).toMatch(/\bprint:hidden\b/);
  });

  it("phone top bar has a Regulatory button of at least 44 px with a count label", () => {
    const link = header(true).match(/<a [^>]*href="\/app\/x\/regulatory"[^>]*>/)?.[0] ?? "";
    expect(link).toContain("size-11");
    expect(header(true)).toContain("Regulatory Intelligence");
  });

  it("leaves the Regulatory button out without the module", () => {
    expect(header(false)).not.toContain("/app/x/regulatory");
  });

  it("gives search, Regulatory and notifications round outlined band buttons", () => {
    for (const path of ["search", "regulatory", "notifications"]) {
      const a = header(true).match(new RegExp(`<a [^>]*href="/app/x/${path}"[^>]*>`))?.[0] ?? "";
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
