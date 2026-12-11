import "server-only";
import { getTranslations } from "next-intl/server";
import type { CustomiseLabels } from "./customise-board";

/** The customise editor's words (en-GB), read on the server and passed to the client editor. */
export async function customiseLabels(
  note?: string,
  opts?: { sizes?: boolean },
): Promise<CustomiseLabels> {
  const t = await getTranslations("workspaceCustomise");
  return {
    open: t("open"),
    title: t("title"),
    intro: t("intro"),
    save: t("save"),
    cancel: t("cancel"),
    reset: t("reset"),
    alwaysShown: t("alwaysShown"),
    hiddenBadge: t("hiddenBadge"),
    // Raw: the editor fills in {card} itself.
    moveUp: t.raw("moveUp") as string,
    moveDown: t.raw("moveDown") as string,
    hide: t.raw("hide") as string,
    show: t.raw("show") as string,
    saved: t("saved"),
    failed: t("failed"),
    note,
    ...(opts?.sizes
      ? {
          sizes: {
            dragHint: t.raw("sizes.dragHint") as string,
            wide: t("sizes.wide"),
            half: t("sizes.half"),
            makeWide: t.raw("sizes.makeWide") as string,
            makeHalf: t.raw("sizes.makeHalf") as string,
            addTitle: t("sizes.addTitle"),
            addIntro: t("sizes.addIntro"),
            add: t.raw("sizes.add") as string,
            addEmpty: t("sizes.addEmpty"),
          },
        }
      : {}),
  };
}

/** Names for a set of card keys, from `workspaceCustomise.<group>.<key>`. */
export async function cardNames(
  group: "dashboardCards" | "staffCards" | "departmentCards" | "areaCards",
  keys: readonly string[],
): Promise<Record<string, string>> {
  const t = await getTranslations(`workspaceCustomise.${group}`);
  return Object.fromEntries(keys.map((k) => [k, t(k as never)]));
}
