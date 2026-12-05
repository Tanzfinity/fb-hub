import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { can, type Workspace } from "@/core/tenancy";
import { legalPaths } from "@/legal/links";
import type { Mode } from "../constants";

/** Says whether answers come from practice mode or the AI service. */
export async function ModeBanner({ ws, mode }: { ws: Workspace; mode: Mode }) {
  const t = await getTranslations("assistant");
  return (
    <Alert tone="info" title={mode === "live" ? t("banner.liveTitle") : t("banner.practiceTitle")}>
      <p>{mode === "live" ? t("banner.live") : t("banner.practice")}</p>
      <p className="mt-1">
        <Link className="underline" href={legalPaths.ai} target="_blank">
          {t("banner.noticeLink")}
        </Link>
      </p>
      {mode === "practice" && can(ws, "assistant.manage") ? (
        <p className="mt-1">
          <Link className="underline" href={`/app/${ws.organisation.slug}/assistant/settings`}>
            {t("banner.settingsLink")}
          </Link>
        </p>
      ) : null}
    </Alert>
  );
}
