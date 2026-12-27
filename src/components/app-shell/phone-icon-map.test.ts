import { existsSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { menuPagesOf } from "./menu-map";
import { PAGE_ICONS, PHONE_ICON_KEYS, settingsIcon } from "./phone-icon-map";
import { OWNER_MENUS, OWNER_SETTINGS } from "./test-menus";

const file = (theme: string, key: string) => `public/phone-icons/${theme}/${key}.webp`;

describe("the phone's 3D symbols", () => {
  it("every page of every menu carries its key and has a symbol", () => {
    for (const page of OWNER_MENUS.flatMap(menuPagesOf).flatMap((p) => [p, ...(p.inside ?? [])])) {
      expect(page.page, page.href).toBeTruthy();
      expect(PAGE_ICONS[page.page!], page.page).toBeTruthy();
    }
    for (const key of Object.keys(messages.app.menus.pages))
      expect(PAGE_ICONS[key], key).toBeTruthy();
  });

  it("no list shows the same symbol twice", () => {
    for (const menu of OWNER_MENUS) {
      const icons = menuPagesOf(menu).map((p) => PAGE_ICONS[p.page!]);
      expect(new Set(icons).size, `${menu.key}: ${icons.join(" ")}`).toBe(icons.length);
    }
    const settings = OWNER_SETTINGS.map((s) => settingsIcon(s.href));
    expect(new Set(settings).size).toBe(settings.length);
  });

  it("every symbol is a small file in both themes", () => {
    for (const key of PHONE_ICON_KEYS)
      for (const theme of ["light", "dark"]) {
        expect(existsSync(file(theme, key)), file(theme, key)).toBe(true);
        expect(statSync(file(theme, key)).size, key).toBeLessThanOrEqual(12 * 1024);
      }
  });
});
