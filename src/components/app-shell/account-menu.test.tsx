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
