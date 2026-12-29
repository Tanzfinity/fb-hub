import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./tenancy", () => ({
  can: (ws: { permissions: Set<string> }, key: string) => ws.permissions.has(key),
}));
const { settingsPages } = await import("./settings-pages");

const names = (...permissions: string[]) =>
  settingsPages(
    {
      organisation: { slug: "acme" },
      permissions: new Set(permissions),
      enabledModules: new Set(),
    } as never,
    {
      organisation: "Organisation",
      colours: "Colours",
      locations: "Properties",
      people: "People",
      roles: "Roles",
      modules: "Modules",
      integrations: "Integrations",
    },
  ).map((p) => `${p.label} ${p.href}`);

describe("settingsPages", () => {
  it("puts Colours after Organisation for people who manage the organisation", () => {
    expect(names("org.manage").slice(0, 3)).toEqual([
      "Organisation /app/acme/settings",
      "Colours /app/acme/settings/colours",
      "Properties /app/acme/settings/locations",
    ]);
  });
  it("offers it to nobody else", () => {
    const other = names("locations.manage", "people.view", "roles.manage", "modules.manage");
    expect(other.join()).not.toContain("Colours");
  });
});
