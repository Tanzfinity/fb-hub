import { getTranslations } from "next-intl/server";
import { can, type Workspace } from "@/core/tenancy";
import { NewMenu } from "./new-menu";
import { newItemsFor, type NewItemKey } from "./new-menu-items";
import { loadMenus } from "./workspace-menus";

/**
 * "New" on a phone's first page, whose header has no room for it. Its list hangs across the
 * nearest `relative` parent.
 */
export async function PhoneNew({ ws }: { ws: Workspace }) {
  const [{ base, scope }, t] = await Promise.all([loadMenus(ws), getTranslations("app.newMenu")]);
  return (
    <NewMenu
      compact
      items={newItemsFor({ modules: ws.enabledModules, can: (p) => can(ws, p), base, scope })}
      labels={{
        button: t("button"),
        heading: t("heading"),
        items: t.raw("items") as Record<NewItemKey, string>,
      }}
    />
  );
}
