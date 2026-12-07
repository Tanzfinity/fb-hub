import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { LayoutGrid } from "lucide-react";
import Link from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/feedback";
import { getActionItems } from "@/components/action-centre/action-list";
import { formatClock, londonToday, nowMs } from "@/core/time";
import { timeZone } from "@/i18n/request";
import type { DashCtx } from "./registry";
import { actionSummary } from "./shape";
import { gates } from "./gates";
import { longDate } from "./format";

function dayPeriod(date: Date): "morning" | "afternoon" | "evening" {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone }).format(date),
  );
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

/** Greeting, what needs the person, the London date and time, and the settings link. */
export async function DashboardHeader({ ctx }: { ctx: DashCtx }) {
  const { ws } = ctx;
  const t = await getTranslations("app.dashboard");
  const now = new Date(nowMs());
  const period = t(`periods.${dayPeriod(now)}`);
  const name = (ws.user.fullName ?? "").trim().split(/\s+/)[0] ?? "";
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-[26px] font-bold tracking-tight sm:text-[28px]">
          {name ? t("greeting", { period, name }) : t("greetingNoName", { period })}
        </h1>
        <Suspense fallback={<Skeleton className="h-5 w-72 max-w-full" />}>
          <HeaderSentence ctx={ctx} />
        </Suspense>
      </div>
      <div className="flex shrink-0 items-center gap-4">
        <p className="text-muted-foreground text-[13px] sm:text-right">
          <time dateTime={now.toISOString()}>
            {longDate(londonToday(now))}
            <br className="hidden sm:block" />
            <span className="sm:hidden">, </span>
            {formatClock(now.toISOString())}
          </time>
        </p>
        {gates.settings(ws) ? (
          <Button variant="outline" size="sm" asChild>
            <Link href={`/app/${ws.organisation.slug}/settings#dashboard`}>
              <LayoutGrid aria-hidden className="size-4!" />
              {t("settingsLink")}
            </Link>
          </Button>
        ) : null}
      </div>
    </div>
  );
}

async function HeaderSentence({ ctx }: { ctx: DashCtx }) {
  const t = await getTranslations("app.dashboard");
  const ta = await getTranslations("actionCentre");
  const items = await getActionItems(ctx.ws);
  if (!items) return <p className="text-muted-foreground min-h-5">{ta("loadFailed")}</p>;
  const { open, urgent } = actionSummary(items, ctx.scope.locationIds, nowMs());
  if (open.length === 0)
    return <p className="text-muted-foreground min-h-5">{t("nothingNeedsYou")}</p>;
  return (
    <p className="text-muted-foreground min-h-5">
      {urgent > 0 ? (
        <>
          <strong className="text-danger font-semibold">
            {t("needsYou", { count: urgent })}
          </strong>{" "}
        </>
      ) : null}
      {t("openInCentre", { count: open.length })}
    </p>
  );
}
