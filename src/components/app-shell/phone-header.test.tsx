import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PhoneContext, PhoneHeader } from "./phone-header";
import { PropertyName, PropertySelect } from "./shell-controls";

const path = vi.hoisted(() => ({ current: "/app/x/tasks" }));
vi.mock("@/components/forms/use-keep", () => ({
  useKeep: () => (call: () => unknown) => call(),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => path.current,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace() {}, push() {}, refresh() {} }),
}));
vi.mock("@/core/property-actions", () => ({ setCurrentProperty: async () => {} }));
beforeEach(() => {
  path.current = "/app/x/tasks";
});

const shared = {
  home: "/app/x",
  phoneProperty: <PropertyName name="Oakmere House" tone="phone" />,
  account: <button type="button">AT</button>,
};
const manager = (assistant = true) =>
  renderToStaticMarkup(
    <PhoneHeader
      {...shared}
      title="Home"
      titleAs="h1"
      property={<span>The property</span>}
      search={{ href: "/app/x/search", label: "Search" }}
      assistant={assistant ? { href: "/app/x/assistant", label: "Manager Assistant" } : undefined}
      newMenu={<button type="button">New</button>}
    />,
  );
const staff = () =>
  renderToStaticMarkup(
    <PhoneHeader
      {...shared}
      title="Today"
      titleAs="h1"
      notifications={{ href: "/app/x/notifications", label: "Notifications", count: 2 }}
    />,
  );
const inOrder = (html: string, parts: string[]) => {
  const at = parts.map((s) => html.indexOf(s));
  expect(at[0]).toBeGreaterThan(-1);
  expect(at).toEqual([...at].sort((a, b) => a - b));
};

describe("PhoneHeader", () => {
  it("shows only below 768 px, stays at the top and never prints", () => {
    const cls = manager().match(/^<header [^>]*class="([^"]*)"/)?.[1] ?? "";
    for (const c of ["bg-header", "sticky", "md:hidden", "print:hidden"]) expect(cls).toContain(c);
  });

  it("on Home: initials, Home over the property, search, then Manager Assistant", () => {
    path.current = "/app/x";
    const html = manager();
    inOrder(html, [">AT<", ">Home</h1>", "Oakmere House", "/app/x/search", "/app/x/assistant"]);
    expect(html).toMatch(/<a [^>]*aria-label="Manager Assistant"/);
    // New is beside "Today" there; the leaf and its property are for the other pages.
    expect(html).not.toContain(">New<");
    expect(html).not.toContain("The property");
  });

  it("has no Manager Assistant for someone who may not open it", () => {
    path.current = "/app/x";
    expect(manager(false)).not.toContain("/assistant");
  });

  it("on Today staff have alerts in place of search", () => {
    path.current = "/app/x";
    const html = staff();
    inOrder(html, [">AT<", ">Today</h1>", "Oakmere House", "/app/x/notifications"]);
    expect(html).not.toContain("/app/x/search");
  });

  it("on other pages a manager's is the leaf, the property, New and search", () => {
    const html = manager();
    inOrder(html, ["font-display", "The property", ">New<", "/app/x/search"]);
    // The leaf alone is seen; the name is still read out.
    expect(html).toContain("[&amp;_.font-display]:sr-only");
    expect(html).not.toContain("<h1");
  });

  it("on other pages staff keep the logo, alerts and their account", () => {
    inOrder(staff(), ["font-display", "/app/x/notifications", ">AT<"]);
  });

  it("every button is 44 px", () => {
    for (const at of ["/app/x", "/app/x/tasks"]) {
      path.current = at;
      for (const a of (manager() + staff()).match(/<a [^>]*>/g) ?? [])
        expect(a).toMatch(/size-\[min\(2\.75rem|min-h-11/);
    }
  });
});

describe("the property under the title", () => {
  it("one property is its name alone; more are a list to pick from, named", () => {
    const one = renderToStaticMarkup(<PropertyName name="Oakmere House" tone="phone" />);
    expect(one).toContain("Oakmere House");
    expect(one).not.toContain("<svg");
    const more = renderToStaticMarkup(
      <PropertySelect
        tone="phone"
        orgSlug="x"
        current="p1"
        properties={[
          { id: "p1", name: "Oakmere House" },
          { id: "p2", name: "Riverside" },
        ]}
        label="Property"
        allLabel="All properties"
        allInitials="O"
        scopeAll={false}
        overviewHref={null}
      />,
    );
    expect(more).toMatch(/<select [^>]*aria-label="Property"/);
    expect(more).toContain("<svg");
  });
});

describe("PhoneContext", () => {
  it("is a light strip under the header, not on the first page, which has the property", () => {
    const strip = () =>
      renderToStaticMarkup(
        <PhoneContext label="Current property" home="/app/x">
          x
        </PhoneContext>,
      );
    expect(strip()).toContain("bg-surface");
    path.current = "/app/x";
    expect(strip()).toBe("");
  });
});
