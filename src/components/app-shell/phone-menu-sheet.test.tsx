import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MenuSheet, type MenuSheetProps } from "./phone-menu-sheet";
import type { MenuKey } from "./menu-map";
import { OWNER_MENUS, OWNER_SETTINGS } from "./test-menus";

vi.mock("@/app/(auth)/actions", () => ({ signOut: async () => {} }));
vi.mock("next-intl", () => ({ useTranslations: () => (k: string) => k }));
vi.mock("next/navigation", () => ({ usePathname: () => "/app/x" }));

const props: MenuSheetProps = {
  menus: OWNER_MENUS,
  more: [
    { href: "/app/x/assistant", label: "Manager Assistant", icon: "assistant" },
    { href: "/app/x/more", label: "All pages", icon: "more" },
    ...OWNER_SETTINGS,
  ],
  name: "Alex Taylor",
  roleLine: "Owner · Oakmere House Hotel",
  profileHref: "/app/x/me",
  showSecurity: true,
  organisations: [
    { id: "o1", name: "Oakmere", slug: "x" },
    { id: "o2", name: "Riverside", slug: "y" },
  ],
  currentOrgId: "o1",
  labels: {
    title: "Menu",
    back: "Back to menu",
    close: "Close",
    profile: "My details",
    account: "Account",
    theme: "Theme",
    security: "Security",
    legal: "Legal",
    newTab: "(opens in a new tab)",
    switchBusiness: "Switch business",
    newBusiness: "New business",
    signOut: "Sign out",
  },
};
const html = (p: Partial<MenuSheetProps> = {}, area?: MenuKey) =>
  renderToStaticMarkup(
    <MenuSheet {...props} {...p} open onClose={() => {}} id="menu" initialArea={area} />,
  );
const hrefs = (m: string) => [...m.matchAll(/<a [^>]*href="([^"]*)"/g)].map((x) => x[1]);

describe("MenuSheet (design 2026-12-23)", () => {
  it("is a dialog named by its heading, with a close button", () => {
    const markup = html();
    expect(markup).toMatch(/^<dialog [^>]*id="menu"/);
    const labelled = markup.match(/aria-labelledby="([^"]+)"/)?.[1];
    expect(markup).toContain(`id="${labelled}"`);
    expect(markup).toMatch(/<button[^>]*aria-label="Close"/);
  });

  it("lists the person's areas as words", () => {
    const areas = [...html().matchAll(/data-area="[^"]*"[^>]*>([^<]*)</g)].map((m) => m[1]);
    expect(areas).toEqual(OWNER_MENUS.map((m) => m.label.replace("&", "&amp;")));
  });

  it("an area opens its grouped pages with 'Back to menu'", () => {
    const markup = html({}, "fnb");
    expect(markup).toMatch(/<button[^>]*>Back to menu<\/button>/);
    expect([...markup.matchAll(/<h3[^>]*>([^<]*)/g)].map((m) => m[1])).toEqual([
      "Service",
      "Menus and allergens",
      "Stock",
    ]);
    const fnb = OWNER_MENUS.find((m) => m.key === "fnb")!;
    expect(hrefs(markup)).toEqual(fnb.columns.flatMap((c) => c.pages.map((p) => p.href)));
  });

  it("Manager Assistant, All pages, Settings and Help are at the foot, as given", () => {
    const links = hrefs(html());
    expect(links.slice(0, props.more.length)).toEqual(props.more.map((m) => m.href));
    expect(hrefs(html({ more: [] }))).not.toContain("/app/x/assistant");
    expect(html()).toMatch(/<a (?=[^>]*href="\/help")(?=[^>]*target="_blank")[^>]*>/);
  });

  it("has the account rows: details, theme, security when allowed, legal, businesses, sign out", () => {
    const markup = html();
    expect(markup).toContain("Owner · Oakmere House Hotel");
    expect(markup).toMatch(/<a [^>]*href="\/app\/x\/me"[^>]*>My details</);
    expect(markup).toContain(">Theme<");
    expect(markup).toMatch(/<a (?=[^>]*href="\/legal")(?=[^>]*target="_blank")[^>]*>/);
    expect(markup).toMatch(/<a (?=[^>]*href="\/app\/x")(?=[^>]*aria-current="true")[^>]*>/);
    expect(markup).toMatch(/href="\/app\/y"/);
    expect(markup).toMatch(/href="\/onboarding"/);
    expect(markup).toMatch(/<button type="submit"[^>]*>[\s\S]*Sign out/);
    expect(markup).toContain("/account/security");
    expect(html({ showSecurity: false })).not.toContain("/account/security");
  });

  it("gives every row a 44 px target", () => {
    for (const a of html().match(/<a [^>]*>/g) ?? []) expect(a).toMatch(/min-h-1[12]/);
  });
});
