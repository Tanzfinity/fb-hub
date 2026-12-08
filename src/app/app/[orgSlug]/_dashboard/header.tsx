import { getTranslations } from "next-intl/server";
import { LayoutGrid, Sparkles } from "lucide-react";
import Link from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { AiLabel } from "@/components/assistant/ai-label";
import { nowMs } from "@/core/time";
import { timeZone } from "@/i18n/request";
import type { DashCtx } from "./registry";
import { gates } from "./gates";

function dayPeriod(date: Date): "morning" | "afternoon" | "evening" {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone }).format(date),
  );
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

/**
 * Greeting, what needs the person, the Ask Manager Assistant pill (when the Assistant is in
 * their menu) and the settings link. The date is in the shell's context row, so not here.
 */
export async function DashboardHeader({ ctx }: { ctx: DashCtx }) {
  const { ws } = ctx;
  const t = await getTranslations("app.dashboard");
  const tAssistant = await getTranslations("assistant");
  const now = new Date(nowMs());
  const period = t(`periods.${dayPeriod(now)}`);
  const name = (ws.user.fullName ?? "").trim().split(/\s+/)[0] ?? "";
  const base = `/app/${ws.organisation.slug}`;
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-[26px] font-semibold tracking-[-0.025em] sm:text-[30px]">
          {name ? t("greeting", { period, name }) : t("greetingNoName", { period })}
        </h1>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {gates.assistant(ws) ? (
          <Button variant="assistant" asChild>
            <Link href={`${base}/assistant`}>
              <Sparkles aria-hidden className="size-4!" />
              {t("askAssistant")}
              <AiLabel label={tAssistant("aiLabel")} />
            </Link>
          </Button>
        ) : null}
        {gates.settings(ws) ? (
          <Button variant="outline" size="sm" asChild>
            <Link href={`${base}/settings#dashboard`}>
              <LayoutGrid aria-hidden className="size-4!" />
              {t("settingsLink")}
            </Link>
          </Button>
        ) : null}
      </div>
    </div>
  );
}
