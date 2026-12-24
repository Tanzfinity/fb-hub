import { describe, expect, it } from "vitest";
import { menuJumpPages, menuPagesOf } from "./menu-map";
import { flattenNav } from "./nav-model";
import { OWNER_MENUS, OWNER_MODEL, OWNER_SETTINGS } from "./test-menus";

describe("the search box's pages", () => {
  const pages = [
    ...flattenNav(OWNER_MODEL),
    ...OWNER_MENUS.flatMap(menuPagesOf),
    ...OWNER_SETTINGS,
  ];
  const found = menuJumpPages({
    menus: OWNER_MENUS,
    settings: OWNER_SETTINGS,
    pages,
    settingsLabel: "Settings",
  });
  const group = (path: string) => found.find((p) => p.href === `/app/x${path}`)?.group;

  it("hold every page in the menus, under its menu's name", () => {
    for (const menu of OWNER_MENUS)
      for (const page of menuPagesOf(menu))
        expect(found.find((p) => p.href === page.href)?.group, page.href).toBe(menu.label);
    expect(group("/stock/waste")).toBe("Food & Beverage");
  });

  it("put the settings under Settings and leave Home without a group", () => {
    expect(group("/settings")).toBe("Settings");
    expect(found.find((p) => p.href === "/app/x")).toMatchObject({ group: undefined });
  });
});
