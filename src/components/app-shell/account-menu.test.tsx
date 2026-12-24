import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AccountMenu } from "./account-menu";

vi.mock("@/app/(auth)/actions", () => ({ signOut: async () => {} }));
vi.mock("next-intl", () => ({ useTranslations: () => (k: string) => k }));
vi.mock("next/navigation", () => ({ usePathname: () => "/app/x/settings" }));

const html = () =>
  renderToStaticMarkup(
    <AccountMenu
      initials="AB"
      name="Alex B"
      roleName="Owner"
      organisations={[{ id: "o1", name: "Oakmere", slug: "x" }]}
      currentOrgId="o1"
      showSecurity
      links={[
        { href: "/app/x/properties", label: "Properties & departments", icon: "properties" },
        { href: "/app/x/settings", label: "Settings & permissions", icon: "settings" },
        { href: "/help", label: "Help", icon: "help", external: true },
      ]}
      labels={{
        account: "Account",
        security: "Security",
        legal: "Legal",
        newTab: "(opens in a new tab)",
        switchBusiness: "Switch business",
        newBusiness: "New business",
        signOut: "Sign out",
      }}
    />,
  );

describe("AccountMenu", () => {
  it("the avatar button keeps its navy fill with the glass rim and shadow", () => {
    const button = html().match(/<button[^>]*aria-label="Account"[^>]*>/)?.[0] ?? "";
    expect(button).toContain("bg-ink");
    expect(button).toContain("glass-rim");
  });

  it("lists the workspace pages that used to sit at the foot of the sidebar", () => {
    const markup = html();
    const at = (s: string) => markup.indexOf(s);
    for (const href of ["/app/x/properties", "/app/x/settings", "/help"])
      expect(markup).toContain(`href="${href}"`);
    expect(at('href="/help"')).toBeLessThan(at("Switch business"));
  });

  it("marks the current page and opens Help in a new tab", () => {
    const markup = html();
    expect(markup).toMatch(
      /<a [^>]*href="\/app\/x\/settings"[^>]*aria-current="page"|<a [^>]*aria-current="page"[^>]*href="\/app\/x\/settings"/,
    );
    const help = markup.match(/<a [^>]*href="\/help"[^>]*>(?:(?!<\/a>).)*<\/a>/)?.[0] ?? "";
    expect(help).toContain('target="_blank"');
    expect(help).toContain("(opens in a new tab)");
  });
});

describe("accountMenuLinks", () => {
  it("the account menu has the same three links as the foot of All pages", async () => {
    const { accountMenuLinks } = await import("./account-links");
    const { NAV_FIXTURES, buildNavFixture } = await import("./test-nav-model");
    const owner = buildNavFixture(NAV_FIXTURES["(a) everything on, owner"]);
    expect(accountMenuLinks(owner).map((l) => l.icon)).toEqual(["properties", "settings", "help"]);
    const me = { href: "/app/x/me", label: "Me", icon: "profile" as const };
    expect(accountMenuLinks(owner, me).map((l) => l.icon)).toEqual([
      "profile",
      "properties",
      "settings",
      "help",
    ]);
    const staff = buildNavFixture(NAV_FIXTURES["(b) frontline staff with a few modules"]);
    expect(accountMenuLinks(staff).map((l) => l.icon)).toEqual(["help"]);
  });
});

describe("server-called shell helpers", () => {
  it("live outside client files, so the server can call them", async () => {
    const { readFileSync } = await import("node:fs");
    for (const f of ["account-links.ts", "header-areas.ts", "needs-you.ts", "nav-model.ts"]) {
      const src = readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
      expect(src.trimStart().startsWith('"use client"'), f).toBe(false);
    }
  });

  it("My details comes first for someone with a page of their own", async () => {
    const { accountMenuLinks } = await import("./account-links");
    const help = { href: "/help", label: "Help", icon: "help" as const };
    const me = { href: "/app/x/me", label: "My details", icon: "me" as const };
    expect(accountMenuLinks({ footer: [help] }, me)).toEqual([me, help]);
    expect(accountMenuLinks({ footer: [help] })).toEqual([help]);
  });
});
