import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MenuSheet, type MenuSheetProps } from "./phone-menu-sheet";
import { OWNER_MENUS, OWNER_SETTINGS } from "./test-menus";

vi.mock("@/app/(auth)/actions", () => ({ signOut: async () => {} }));
vi.mock("next-intl", () => ({ useTranslations: () => (k: string) => k }));
vi.mock("next/navigation", () => ({ usePathname: () => "/app/x" }));

const props: MenuSheetProps = {
  menus: OWNER_MENUS,
  allPages: { href: "/app/x/more", label: "All pages", icon: "more" },
  assistant: { href: "/app/x/assistant", label: "Manager Assistant", icon: "assistant" },
  settings: OWNER_SETTINGS.filter((s) => s.href !== "/help"),
  help: OWNER_SETTINGS.find((s) => s.href === "/help"),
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
    settings: "Settings",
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
const html = (
  p: Partial<MenuSheetProps> = {},
  view?: Parameters<typeof MenuSheet>[0]["initialView"],
) =>
  renderToStaticMarkup(
    <MenuSheet {...props} {...p} open onClose={() => {}} id="menu" initialView={view} />,
  );
const hrefs = (m: string) => [...m.matchAll(/<a [^>]*href="([^"]*)"/g)].map((x) => x[1]);

describe("MenuSheet (design 2026-12-23)", () => {
  it("fills the page under the header, named by its heading, and is hidden while closed", () => {
    const markup = html();
    expect(markup).toMatch(/^<section [^>]*id="menu"/);
    expect(markup.match(/^<section [^>]*>/)?.[0]).not.toContain("hidden=");
    const labelled = markup.match(/aria-labelledby="([^"]+)"/)?.[1];
    expect(markup).toMatch(new RegExp(`<h2 id="${labelled}"[^>]*>Menu</h2>`));
    expect(
      renderToStaticMarkup(<MenuSheet {...props} open={false} onClose={() => {}} id="menu" />),
    ).toMatch(/^<section [^>]*hidden=""/);
  });

  it("lists the person's areas as words", () => {
    const areas = [...html().matchAll(/data-area="[^"]*"[^>]*>([^<]*)</g)].map((m) => m[1]);
    expect(areas).toEqual([...OWNER_MENUS.map((m) => m.label.replace("&", "&amp;")), "Settings"]);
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

  it("All pages, Settings and Help are one row under the areas, then Manager Assistant", () => {
    expect(hrefs(html())).toEqual(["/app/x/more", "/help", "/app/x/assistant"]);
    expect(hrefs(html({ assistant: undefined }))).not.toContain("/app/x/assistant");
    expect(html()).toMatch(/<a (?=[^>]*href="\/help")(?=[^>]*target="_blank")[^>]*>/);
  });

  it("Settings opens the settings pages and the account, with 'Back to menu'", () => {
    const markup = html({}, "settings");
    expect(markup).toMatch(/<button[^>]*>Back to menu<\/button>/);
    expect(hrefs(markup).slice(0, props.settings.length)).toEqual(
      props.settings.map((s) => s.href),
    );
  });

  it("has the account rows: details, theme, security when allowed, legal, businesses, sign out", () => {
    const markup = html({}, "settings");
    expect(markup).toContain("Owner · Oakmere House Hotel");
    expect(markup).toMatch(/<a [^>]*href="\/app\/x\/me"[^>]*>My details</);
    expect(markup).toContain(">Theme<");
    expect(markup).toMatch(/<a (?=[^>]*href="\/legal")(?=[^>]*target="_blank")[^>]*>/);
    expect(markup).toMatch(/<a (?=[^>]*href="\/app\/x")(?=[^>]*aria-current="true")[^>]*>/);
    expect(markup).toMatch(/href="\/app\/y"/);
    expect(markup).toMatch(/href="\/onboarding"/);
    expect(markup).toMatch(/<button type="submit"[^>]*>[\s\S]*Sign out/);
    expect(markup).toContain("/account/security");
    expect(html({ showSecurity: false }, "settings")).not.toContain("/account/security");
  });

  it("gives every row a 44 px target", () => {
    for (const a of (html() + html({}, "settings")).match(/<a [^>]*>/g) ?? [])
      expect(a).toMatch(/min-h-1[12]/);
  });
});
