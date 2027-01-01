import "server-only";
import { getTranslations } from "next-intl/server";
import { settingsPages } from "@/core/settings-pages";
import { canSeeSettings, type Workspace } from "@/core/tenancy";
import { withHelpAndSettings, withWords, type JumpItem } from "./jump-filter";
import { menuJumpPages } from "./menu-map";
import { loadMenus } from "./workspace-menus";

/**
 * The pages this person may open, as the search box and the Search page offer them: the menus'
 * pages, then the settings pages the menus lack, each with the other words people use for it.
 */
export async function jumpPages(ws: Workspace): Promise<JumpItem[]> {
  const [{ base, menus, settings, pages }, t, tm, ts] = await Promise.all([
    loadMenus(ws),
    getTranslations("app.jump"),
    getTranslations("app.menus"),
    getTranslations("settings"),
  ]);
  const menuPages = menuJumpPages({ menus, settings, pages, settingsLabel: tm("settings") });
  const all = withHelpAndSettings(
    menuPages,
    canSeeSettings(ws)
      ? settingsPages(ws, {
          organisation: ts("nav.organisation"),
          colours: ts("nav.colours"),
          locations: ts("nav.locations"),
          people: ts("nav.people"),
          roles: ts("nav.roles"),
          modules: ts("nav.modules"),
          integrations: ts("nav.integrations"),
        })
      : [],
    [],
    { settings: t("groupSettings"), help: t("groupHelp") },
  );
  return withWords(all, base, t.raw("words") as Record<string, string>);
}
