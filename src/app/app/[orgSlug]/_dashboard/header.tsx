import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { CalendarDays, LayoutGrid } from "lucide-react";
import Link from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/feedback";
import { OverviewScene } from "@/components/brand/overview-scene";
import { NAVY_ICON_BUTTON } from "@/components/app-shell/phone-header";
import { formatLongDate, nowMs } from "@/core/time";
import { timeZone } from "@/i18n/request";
import { cn } from "@/lib/utils";
import type { DashCtx } from "./registry";
import { gates } from "./gates";
import { AreaTilesNav } from "./area-tiles-nav";

function dayPeriod(date: Date): "morning" | "afternoon" | "evening" {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone }).format(date),
  );
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

/**
 * The Overview's top, from the approved boards (08/12/2026).
 *
 * Below 768 px: the navy hero. It continues the shell's navy header and property strip
 * (`PhoneContext`, which already shows the property picker, so the hero does not repeat it)
 * with today's date, the page title, the greeting and the area tiles (Rooms, F&B, People,
 * Safety: the first page of each group in the person's menu).
 *
 * From 768 px: the greeting over the landscape scene. The scene is positioned against the
 * overview grid (`relative isolate` in page.tsx) and sits behind the first cards, as on the
 * board; the date is in the shell's top bar there, so it is not repeated.
 *
 * The dashboard settings link stays for people who could see it. The Ask Manager Assistant
 * entry moved to the Manager Assistant card (same gate).
 */
export async function DashboardHeader({ ctx }: { ctx: DashCtx }) {
  const { ws } = ctx;
  const t = await getTranslations("app.dashboard");
  const now = new Date(nowMs());
  const period = t(`periods.${dayPeriod(now)}`);
  const name = (ws.user.fullName ?? "").trim().split(/\s+/)[0] ?? "";
  const greeting = name ? t("greeting", { period, name }) : t("greetingNoName", { period });
  const base = `/app/${ws.organisation.slug}`;
  const settingsHref = gates.settings(ws) ? `${base}/settings#dashboard` : null;

  return (
    <>
      <div
        data-phone-hero
        className={cn(
          "text-sidebar-foreground relative -mx-4 -mt-6 overflow-hidden px-4 pt-1 pb-6 [--ring:var(--accent)] sm:-mx-8 sm:px-8 md:hidden print:hidden",
          "bg-[linear-gradient(170deg,var(--sidebar)_0%,var(--hero-band-mid)_60%,var(--hero-band-end)_100%)]",
        )}
      >
        <svg
          viewBox="0 0 390 330"
          preserveAspectRatio="none"
          aria-hidden="true"
          focusable="false"
          className="pointer-events-none absolute inset-0 size-full"
        >
          <path
            d="M0 230 70 200 140 222 220 186 300 214 390 190V330H0z"
            className="fill-hero-hill-1"
            opacity=".55"
          />
          <path
            d="M0 262 90 240 180 258 280 236 390 254V330H0z"
            className="fill-hero-hill-2"
            opacity=".55"
          />
        </svg>
        <p data-overview-date className="relative flex items-center gap-2 text-sm font-medium">
          <CalendarDays aria-hidden className="size-[18px] shrink-0" />
          {formatLongDate(now)}
        </p>
        <div className="relative mt-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[27px] leading-tight font-semibold tracking-[-0.02em]">
              {t("pageTitle")}
            </h1>
            <p className="text-sidebar-muted mt-1 text-sm">{greeting}</p>
          </div>
          {settingsHref ? (
            <Link
              href={settingsHref}
              aria-label={t("settingsLink")}
              className={cn(
                NAVY_ICON_BUTTON,
                "flex size-11 shrink-0 items-center justify-center rounded-full",
              )}
            >
              <LayoutGrid aria-hidden className="size-5" />
            </Link>
          ) : null}
        </div>
        <div className="relative mt-4">
          <Suspense fallback={<Skeleton className="bg-surface/20 h-[78px] w-full rounded-2xl" />}>
            <AreaTilesNav ctx={ctx} />
          </Suspense>
        </div>
      </div>

      <div className="hidden min-w-0 flex-col items-start gap-4 md:flex lg:flex-row lg:items-end lg:justify-between">
        <OverviewScene className="absolute -top-8 -left-8 -z-10 hidden h-[340px] w-[calc(100%+4rem)] md:block lg:h-[300px]" />
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="text-[30px] leading-tight font-semibold tracking-[-0.025em] xl:text-[38px]">
            {greeting}
          </h1>
          <p className="text-foreground text-lg">{t("greetingSub")}</p>
        </div>
        {settingsHref ? (
          <Button variant="outline" size="sm" asChild className="shrink-0">
            <Link href={settingsHref}>
              <LayoutGrid aria-hidden className="size-4!" />
              {t("settingsLink")}
            </Link>
          </Button>
        ) : null}
      </div>
    </>
  );
}
