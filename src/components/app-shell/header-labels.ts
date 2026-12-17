import "server-only";
import { getTranslations } from "next-intl/server";
import { HEADER_AREA_ORDER, type HeaderAreaKey } from "./header-areas";
import type { HeaderLabels } from "./header-menu-state";

/** The header's words (`app.header` and `app.nav` in the messages file), for the shell and the phone Overview. */
export async function headerLabels(): Promise<HeaderLabels> {
  const [t, th] = await Promise.all([getTranslations("app"), getTranslations("app.header")]);
  const byKey = (group: string) =>
    Object.fromEntries(HEADER_AREA_ORDER.map((k) => [k, th(`${group}.${k}`)])) as Record<
      HeaderAreaKey,
      string
    >;
  return {
    areasLabel: th("areasLabel"),
    short: byKey("areas"),
    names: byKey("areaNames"),
    hints: byKey("areaHints"),
    allPagesHint: th("allPagesHint"),
    pagesOf: th.raw("pagesOf") as string,
    needsYou: th("needsYou"),
    nothingNeedsYou: th("nothingNeedsYou"),
    loading: th("loading"),
    loadError: th("loadError"),
    retry: th("retry"),
    close: th("close"),
    openDashboard: th.raw("openDashboard") as string,
    allPages: th("allPages"),
    allPagesTitle: th("allPagesTitle"),
    soon: th("soon"),
    businessLinks: th("businessLinks"),
    findPage: th("findPage"),
    findPagePlaceholder: th("findPagePlaceholder"),
    noMatches: th("noMatches"),
    dashboard: th("dashboard"),
    newTab: t("nav.opensInNewTab"),
    lines: t.raw("nav.lines") as Record<string, string>,
  };
}
