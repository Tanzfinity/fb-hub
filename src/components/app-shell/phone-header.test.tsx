import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PhoneContext, PhoneHeader } from "./phone-header";

const manager = () =>
  renderToStaticMarkup(
    <PhoneHeader
      home="/app/x"
      property={<span>Oakmere House</span>}
      search={{ href: "/app/x/search", label: "Search" }}
      newMenu={<button type="button">New</button>}
    />,
  );
const staff = () =>
  renderToStaticMarkup(
    <PhoneHeader
      home="/app/x"
      notifications={{ href: "/app/x/notifications", label: "Notifications", count: 2 }}
      account={<button type="button">AT</button>}
    />,
  );

describe("PhoneHeader", () => {
  it("shows only below 768 px, stays at the top and never prints", () => {
    const cls = manager().match(/^<header [^>]*class="([^"]*)"/)?.[1] ?? "";
    for (const c of ["bg-header", "sticky", "md:hidden", "print:hidden"]) expect(cls).toContain(c);
  });

  it("a manager's is the leaf, the property, Search and New, in that order", () => {
    const html = manager();
    const at = ["font-display", "Oakmere House", "/app/x/search", ">New<"].map((s) =>
      html.indexOf(s),
    );
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at[0]).toBeGreaterThan(-1);
    // The leaf alone is seen; the name is still read out.
    expect(html).toContain("[&amp;_.font-display]:sr-only");
    expect(html).not.toContain("/notifications");
  });

  it("staff keep the logo, alerts and their account", () => {
    const html = staff();
    expect(html).toContain("/app/x/notifications");
    expect(html).toContain(">AT<");
    expect(html).not.toContain("/app/x/search");
  });
});

describe("PhoneContext", () => {
  it("is a light strip under the header", () => {
    const html = renderToStaticMarkup(<PhoneContext>x</PhoneContext>);
    expect(html).toContain("bg-surface");
  });
});
