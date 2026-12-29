import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { SettingsNav } from "@/components/app-shell/settings-nav";
import { settingsPages } from "@/core/settings-pages";
import type { Workspace } from "@/core/tenancy";

/**
 * The top of a settings list page: the name of the page itself (not "Settings" on all of them),
 * its buttons, then the settings tabs. Pages about one record have a way back instead.
 */
export async function SettingsTop({
  ws,
  title,
  description,
  actions,
}: {
  ws: Workspace;
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const t = await getTranslations("settings");
  const items = settingsPages(ws, {
    organisation: t("nav.organisation"),
    colours: t("nav.colours"),
    locations: t("nav.locations"),
    people: t("nav.people"),
    roles: t("nav.roles"),
    modules: t("nav.modules"),
    integrations: t("nav.integrations"),
  });
  return (
    <>
      <PageHeader title={title} description={description} actions={actions} />
      <SettingsNav items={items} label={t("title")} />
    </>
  );
}
