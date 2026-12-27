import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { menuPagesOf } from "./menu-map";
import { flattenNav } from "./nav-model";
import { phoneLooks } from "./phone-look";
import { OWNER_MENUS, OWNER_MODEL, OWNER_SETTINGS } from "./test-menus";

const menus = OWNER_MENUS;
const pages = [
  ...flattenNav(OWNER_MODEL),
  ...menus.flatMap(menuPagesOf).flatMap((p) => [p, ...(p.inside ?? [])]),
];
const raw = (key: string) => (messages.app.menus as Record<string, unknown>)[key];
const looks = phoneLooks({ menus, settings: OWNER_SETTINGS, pages, raw });

describe("a page as a picture row", () => {
  it("has a symbol for every page, and a line for every page of the menus and settings", () => {
    for (const p of [...pages, ...OWNER_SETTINGS]) expect(looks[p.href]?.icon, p.href).toBeTruthy();
    for (const p of [...menus.flatMap(menuPagesOf), ...OWNER_SETTINGS])
      expect(looks[p.href].line, p.href).toBeTruthy();
  });
  it("uses each page's own symbol", () => {
    const at = (path: string) => looks[`/app/x${path}`].icon;
    expect([at("/tasks"), at("/kitchen"), at("/inbox"), at("/actions")]).toEqual([
      "tasks",
      "kitchen",
      "tasks",
      "bell",
    ]);
  });
});
