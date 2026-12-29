import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { Workspace } from "@/core/tenancy";
import messages from "@/messages/en-GB.json";

vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "allergens" }),
}));
vi.mock("@/core/tenancy", () => ({
  can: (ws: Workspace, permission: "allergens.manage") => ws.permissions.has(permission),
}));
vi.mock("../data", () => ({
  loadCheckDishes: async () => ({ dishes: [], failed: false }),
  loadMenus: async () => ({ menus: [], failed: false }),
}));

import { EventDietaryCheck } from "./event-dietary-check";

const page = async (permissions: string[]) =>
  renderToStaticMarkup(
    await EventDietaryCheck({
      ws: {
        organisation: { slug: "test" },
        permissions: new Set(permissions),
      } as unknown as Workspace,
      lines: [{}] as never,
      action: "/sheet",
      menuId: undefined,
      version: null,
    }),
  );

it("with no menu yet, links to the menus only for people who may open that page", async () => {
  expect(await page(["allergens.manage"])).toContain("/app/test/allergens/menus");
  expect(await page(["allergens.approve"])).toContain("/app/test/allergens/menus");
  const owner = await page(["allergens.assign"]);
  expect(owner).toContain(messages.allergens.eventCheck.noMenus);
  expect(owner).not.toContain("/allergens/menus");
});
