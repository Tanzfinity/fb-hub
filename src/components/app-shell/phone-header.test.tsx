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

describe("PhoneHeader (approved phone board, 12/12/2026)", () => {
  it("is a light header, only below 768 px, never printed", () => {
    const cls = header(true).match(/^<header [^>]*class="([^"]*)"/)?.[1] ?? "";
    expect(cls).toContain("bg-surface");
    expect(cls).not.toContain("bg-sidebar");
    expect(cls).toMatch(/\bmd:hidden\b/);
    expect(cls).toMatch(/\bprint:hidden\b/);
  });

  it("phone top bar has a Regulatory button of at least 44 px with a count label", () => {
    const link = header(true).match(/<a [^>]*href="\/app\/x\/regulatory"[^>]*>/)?.[0] ?? "";
    expect(link).toContain("size-11");
    expect(link).toContain("glass-tint");
    expect(header(true)).toContain("Regulatory Intelligence");
  });

  it("leaves the Regulatory button out without the module", () => {
    expect(header(false)).not.toContain("/app/x/regulatory");
  });

  it("gives search and notifications crystal-clear glass round buttons", () => {
    const search = header(true).match(/<a [^>]*href="\/app\/x\/search"[^>]*>/)?.[0] ?? "";
    expect(search).toContain("glass-button");
    const bell = header(true).match(/<a [^>]*href="\/app\/x\/notifications"[^>]*>/)?.[0] ?? "";
    expect(bell).toContain("glass-button");
  });

  it("gives the Regulatory button pale navy tinted glass", () => {
    const reg = header(true).match(/<a [^>]*href="\/app\/x\/regulatory"[^>]*>/)?.[0] ?? "";
    expect(reg).toContain("glass-tint tint-ink");
    expect(reg).not.toContain("gloss-regulatory");
  });
});

describe("PhoneContext", () => {
  it("is a light strip under the header", () => {
    const html = renderToStaticMarkup(<PhoneContext>x</PhoneContext>);
    expect(html).toContain("bg-surface");
    expect(html).not.toContain("bg-sidebar");
  });
});
