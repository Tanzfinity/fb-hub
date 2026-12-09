import "server-only";
import { getTranslations } from "next-intl/server";
import type { CustomiseLabels } from "./customise-board";

/** The customise editor's words (en-GB), read on the server and passed to the client editor. */
export async function customiseLabels(note?: string): Promise<CustomiseLabels> {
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
  };
}

/** Names for a set of card keys, from `workspaceCustomise.<group>.<key>`. */
export async function cardNames(
  group: "dashboardCards" | "staffCards" | "departmentCards",
  keys: readonly string[],
): Promise<Record<string, string>> {
  const t = await getTranslations(`workspaceCustomise.${group}`);
  return Object.fromEntries(keys.map((k) => [k, t(k as never)]));
}
