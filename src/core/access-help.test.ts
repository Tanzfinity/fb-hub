import { describe, expect, it } from "vitest";
import { accessHelp, moduleAnswer, notFoundAnswer, roleAnswer } from "./access-help";
import { MODULE_KEYS, type ModuleKey } from "./modules";
import type { PermissionKey } from "./permissions";

const help = (
  permissions: PermissionKey[],
  { off = [], notInPlan = [], notMine = [] }: Record<string, ModuleKey[]> = {},
) => {
  const without = (...lists: ModuleKey[][]) =>
    new Set(MODULE_KEYS.filter((m) => !lists.flat().includes(m)));
  return accessHelp({
    organisation: { slug: "x" },
    permissions: new Set(permissions),
    grantedModules: without(notInPlan),
    orgModules: without(notInPlan, off),
    enabledModules: without(notInPlan, off, notMine),
  });
};

describe("a page the role leaves out", () => {
  it("sends whoever manages roles to Roles, and says that their own is for somebody else", () => {
    expect(roleAnswer(help(["roles.manage"]))).toEqual({
      say: "ownRole",
      link: { words: "openRoles", href: "/app/x/settings/roles" },
    });
  });

  it("sends whoever appoints the Head Chef to People, for allergen records only", () => {
    const owner = help(["roles.manage", "allergens.assign", "people.view"]);
    expect(roleAnswer(owner, true)).toEqual({
      say: "allergens",
      link: { words: "openPeople", href: "/app/x/settings/people" },
    });
    expect(roleAnswer(owner).say).toBe("ownRole");
    // No link to a page they can't open.
    expect(roleAnswer(help(["allergens.assign"]), true).link).toBeUndefined();
  });

  it("tells anyone else to ask their manager", () => {
    expect(roleAnswer(help(["people.view", "modules.manage"]))).toEqual({ say: "manager" });
    expect(roleAnswer(help([]), true)).toEqual({ say: "manager" });
    // Outside a business nothing is known about the person.
    expect(roleAnswer(null, true)).toEqual({ say: "manager" });
  });
});

describe("a page of a module that isn't on", () => {
  it.each([
    ["off", { off: ["stock"] }, "/app/x/settings/modules"],
    ["plan", { notInPlan: ["stock"] }, "/app/x/settings/modules"],
    ["department", { notMine: ["stock"] }, "/app/x/settings/modules/departments"],
  ] as const)("says why to whoever switches modules on: %s", (say, state, href) => {
    const h = help(["modules.manage"], state as unknown as Record<string, ModuleKey[]>);
    expect(notFoundAnswer(h, "/app/x/stock/waste")).toEqual({
      say,
      module: "stock",
      link: { words: "openModules", href },
    });
  });

  it("stays 'Page not found' for anybody else", () => {
    expect(notFoundAnswer(help(["org.manage"], { off: ["stock"] }), "/app/x/stock")).toBeNull();
    expect(notFoundAnswer(null, "/app/x/stock")).toBeNull();
  });

  it("stays 'Page not found' with the module on: a record that is hidden is never given away", () => {
    const owner = help([...(["modules.manage", "roles.manage"] as const)], { off: ["spa"] });
    for (const p of ["/app/x/stock/items/1", "/app/x/nowhere", "/app/x", "/app/other/spa", "/spa"])
      expect(notFoundAnswer(owner, p), p).toBeNull();
    // With it off, every address of the module gets the same answer.
    expect(notFoundAnswer(owner, "/app/x/spa/bookings/1")).toEqual(
      notFoundAnswer(owner, "/app/x/spa/bookings/2"),
    );
  });

  it("names the module that is missing when a page needs two", () => {
    const h = help(["modules.manage"], { off: ["hr_pay"] });
    expect(notFoundAnswer(h, "/app/x/staff/pay")?.module).toBe("hr_pay");
    expect(notFoundAnswer(h, "/app/x/staff")).toBeNull();
    expect(moduleAnswer(h, ["tasks"])).toBeNull();
  });
});
