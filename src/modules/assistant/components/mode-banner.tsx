import { getTranslations } from "next-intl/server";
import { ModePill } from "@/components/assistant/assistant-panel";
import Link from "@/components/ui/link";
import { can, type Workspace } from "@/core/tenancy";
import { legalPaths } from "@/legal/links";
import type { Mode } from "../constants";

/** Text links in the note: 44px tall so they are easy to tap on phones. */
const BANNER_LINK = "text-primary inline-flex min-h-11 items-center font-semibold underline";

/**
 * Says whether answers come from practice mode or the AI service, as a quiet note inside the
 * assistant surface: the mode as a tint pill (`ModePill`), what it means, the AI notice and (for
 * managers in practice mode) the settings link. Inside `AskPanel` the pill sits beside the
 * panel title instead (`pill={false}`).
 */
export async function ModeBanner({
  ws,
  mode,
  pill = true,
}: {
  ws: Workspace;
  mode: Mode;
  pill?: boolean;
}) {
  const t = await getTranslations("assistant");
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {pill ? (
          <ModePill label={mode === "live" ? t("banner.liveTitle") : t("banner.practiceTitle")} />
        ) : null}
        <span className="text-muted-foreground">
          {mode === "live" ? t("banner.live") : t("banner.practice")}
        </span>
      </p>
      <p className="flex flex-wrap gap-x-4">
        <Link className={BANNER_LINK} href={legalPaths.ai} target="_blank">
          {t("banner.noticeLink")}
        </Link>
        {mode === "practice" && can(ws, "assistant.manage") ? (
          <Link className={BANNER_LINK} href={`/app/${ws.organisation.slug}/assistant/settings`}>
            {t("banner.settingsLink")}
          </Link>
        ) : null}
      </p>
    </div>
  );
}
