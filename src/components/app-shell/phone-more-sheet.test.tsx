import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MoreSheet, type MoreSheetProps } from "./phone-more-sheet";

vi.mock("@/app/(auth)/actions", () => ({ signOut: async () => {} }));
vi.mock("next-intl", () => ({ useTranslations: () => (k: string) => k }));
vi.mock("next/navigation", () => ({ usePathname: () => "/app/x" }));

const props: MoreSheetProps = {
  initials: "AT",
  name: "Alex Taylor",
  roleLine: "Owner · Oakmere House Hotel",
  profileHref: "/app/x/me",
  allPagesHref: "/app/x/more",
  links: [
    { href: "/app/x/properties", label: "Properties & departments", icon: "properties" },
    { href: "/app/x/settings", label: "Settings & permissions", icon: "settings" },
    { href: "/help", label: "Help", icon: "help", external: true },
  ],
  showSecurity: true,
  organisations: [
    { id: "o1", name: "Oakmere", slug: "x" },
    { id: "o2", name: "Riverside", slug: "y" },
  ],
  currentOrgId: "o1",
  labels: {
    title: "More",
    close: "Close",
    profile: "Profile",
    allPages: "All pages",
    allPagesHint: "Every page, by area",
    yourBusiness: "Your business",
    support: "Support",
    account: "Account",
    theme: "Theme",
    security: "Security",
    legal: "Legal",
    newTab: "(opens in a new tab)",
    switchBusiness: "Switch business",
    newBusiness: "New business",
    signOut: "Sign out",
    hints: {
      properties: "Sites, departments, opening hours",
      settings: "Roles, modules, integrations, billing",
      help: "Guides, what's new, contact us",
    },
  },
};
const html = (p: Partial<MoreSheetProps> = {}) =>
  renderToStaticMarkup(<MoreSheet {...props} {...p} open={false} onClose={() => {}} id="more" />);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/'/g, "&#x27;");

describe("MoreSheet (approved phone board, 12/12/2026)", () => {
  it("is a dialog named by its heading, with a close button", () => {
    const markup = html();
    expect(markup).toMatch(/^<dialog [^>]*id="more"/);
    const labelled = markup.match(/aria-labelledby="([^"]+)"/)?.[1];
    expect(markup).toContain(`id="${labelled}"`);
    expect(markup).toMatch(/<button[^>]*aria-label="Close"/);
  });

  it("starts with who the person is and a Profile link", () => {
    const markup = html();
    expect(markup).toContain(">AT<");
    expect(markup).toContain("Alex Taylor");
    expect(markup).toContain("Owner · Oakmere House Hotel");
    expect(markup).toMatch(/<a [^>]*href="\/app\/x\/me"[^>]*>Profile</);
  });

  it("keeps every page reachable through an All pages row", () => {
    expect(html()).toMatch(/<a [^>]*href="\/app\/x\/more"[\s\S]*?All pages[\s\S]*?Every page/);
  });

  it("groups the permitted links under Your business and Support, with their hints", () => {
    const markup = html();
    const business = markup.indexOf("Your business");
    const support = markup.indexOf("Support");
    expect(business).toBeGreaterThan(-1);
    expect(markup.indexOf(esc("Properties & departments"))).toBeGreaterThan(business);
    expect(markup.indexOf(esc("Settings & permissions"))).toBeLessThan(support);
    expect(markup.indexOf(">Help<")).toBeGreaterThan(support);
    expect(markup).toContain("Sites, departments, opening hours");
    expect(markup).toContain(esc("Guides, what's new, contact us"));
    expect(markup).toMatch(/<a (?=[^>]*href="\/help")(?=[^>]*target="_blank")[^>]*>/);
  });

  it("leaves out a group with no links (no Settings permission, no business links)", () => {
    const markup = html({
      links: [{ href: "/help", label: "Help", icon: "help", external: true }],
    });
    expect(markup).not.toContain("Your business");
    expect(markup).toContain("Support");
  });

  it("has the account rows: security when allowed, legal, switch business and sign out", () => {
    const markup = html();
    expect(markup).toMatch(/href="\/account\/security"/);
    expect(markup).toMatch(/<a (?=[^>]*href="\/legal")(?=[^>]*target="_blank")[^>]*>/);
    expect(markup).toContain("Switch business");
    expect(markup).toMatch(/<a (?=[^>]*href="\/app\/x")(?=[^>]*aria-current="true")[^>]*>/);
    expect(markup).toMatch(/href="\/app\/y"/);
    expect(markup).toMatch(/href="\/onboarding"/);
    expect(markup).toMatch(/<button type="submit"[^>]*>[\s\S]*Sign out/);
    expect(html({ showSecurity: false })).not.toContain("/account/security");
  });

  it("has the theme choice", () => {
    expect(html()).toContain(">Theme<");
    expect(html()).toContain('aria-label="label"');
  });

  it("gives every row a 44 px target", () => {
    const markup = html();
    for (const a of markup.match(/<a [^>]*>/g) ?? []) expect(a).toMatch(/min-h-11/);
  });
});
