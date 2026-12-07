import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { can, type Workspace } from "@/core/tenancy";
import { legalPaths } from "@/legal/links";
import type { Mode } from "../constants";

/**
 * Says whether answers come from practice mode or the AI service, as a quiet note inside the
 * assistant surface: the mode as a tint pill, what it means, the AI notice and (for managers in
 * practice mode) the settings link.
 */
export async function ModeBanner({ ws, mode }: { ws: Workspace; mode: Mode }) {
  const t = await getTranslations("assistant");
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="bg-tint text-tint-foreground rounded-full px-2.5 py-0.5 text-xs font-bold">
          {mode === "live" ? t("banner.liveTitle") : t("banner.practiceTitle")}
        </span>
        <span className="text-muted-foreground">
          {mode === "live" ? t("banner.live") : t("banner.practice")}
        </span>
      </p>
      <p className="flex flex-wrap gap-x-4 gap-y-1">
        <Link className="text-primary font-semibold underline" href={legalPaths.ai} target="_blank">
          {t("banner.noticeLink")}
        </Link>
        {mode === "practice" && can(ws, "assistant.manage") ? (
          <Link
            className="text-primary font-semibold underline"
            href={`/app/${ws.organisation.slug}/assistant/settings`}
          >
            {t("banner.settingsLink")}
          </Link>
        ) : null}
      </p>
    </div>
  );
}
