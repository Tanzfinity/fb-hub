import { Suspense } from "react";
import { cookies } from "next/headers";
import { getTranslations } from "next-intl/server";
import { CalendarDays, LayoutGrid } from "lucide-react";
import Link from "@/components/ui/link";
import { Skeleton } from "@/components/ui/feedback";
import {
  HEADER_BACKGROUNDS,
  HEADER_BACKGROUND_COOKIE,
  headerBackgroundImage,
} from "@/components/brand/header-backgrounds";
import { NAVY_ICON_BUTTON } from "@/components/app-shell/phone-header";
import { formatLongDate, nowMs } from "@/core/time";
import { timeZone } from "@/i18n/request";
import { cn } from "@/lib/utils";
import type { DashCtx } from "./registry";
import { gates } from "./gates";
import { AreaTilesNav } from "./area-tiles-nav";
import { BackgroundPicker, type BackgroundPickerLabels } from "./background-picker";
import { loadHeaderBackground } from "./header-background";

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
 * Both shapes draw the person's chosen header background (owner-approved boards,
 * 09/12/2026: nine drawn designs or their own photo, chosen with "Change background" and
 * saved to their account; only they see it. `loadHeaderBackground` falls back to the part 1
 * device cookie until they first save).
 *
 * Below 768 px: the hero. It continues the shell's navy header and property strip
 * (`PhoneContext`, which already shows the property picker, so the hero does not repeat it)
 * with today's date, the page title, the greeting and the glass area tiles (Rooms, F&B,
 * People, Safety: the first page of each group in the person's menu).
 *
 * From 768 px: the greeting in white on a 300 px band. The band is positioned against the
 * overview grid (`relative isolate` in page.tsx) and the first cards overlap its foot; the
 * date is in the shell's top bar there, so it is not repeated.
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
  const tb = await getTranslations("app.dashboard.background");
  const pickerLabels: BackgroundPickerLabels = {
    change: tb("change"),
    title: tb("title"),
    hint: tb("hint"),
    save: tb("save"),
    saving: tb("saving"),
    cancel: tb("cancel"),
    photo: tb("photo"),
    upload: tb("upload"),
    replace: tb("replace"),
    uploading: tb("uploading"),
    photoHint: tb("photoHint"),
    photoDemo: tb("photoDemo"),
    photoFailed: tb("photoFailed"),
    saveFailed: tb("saveFailed"),
    names: Object.fromEntries(HEADER_BACKGROUNDS.map((id) => [id, tb(`names.${id}`)])) as Record<
      (typeof HEADER_BACKGROUNDS)[number],
      string
    >,
  };
  const background = await loadHeaderBackground(
    ws,
    (await cookies()).get(HEADER_BACKGROUND_COOKIE)?.value,
  );
  const picker = {
    current: background.selected,
    photoUrl: background.photoUrl,
    orgSlug: ws.organisation.slug,
    orgId: ws.organisation.id,
    userId: ws.user.id,
    canUpload: !ws.user.isAnonymous,
    labels: pickerLabels,
  };

  return (
    <>
      <div
        data-phone-hero
        className="text-sidebar-foreground bg-sidebar relative -mx-4 -mt-6 overflow-hidden px-4 pt-1 pb-6 [--ring:var(--accent)] sm:-mx-8 sm:px-8 md:hidden print:hidden"
      >
        <div
          aria-hidden="true"
          data-header-background="phone"
          className="pointer-events-none absolute inset-0 bg-cover bg-center"
          style={{
            backgroundImage: headerBackgroundImage(
              background.selected,
              background.photoUrl,
              "phone",
            ),
          }}
        />
        <p data-overview-date className="relative flex items-center gap-2 text-sm font-medium">
          <CalendarDays aria-hidden className="size-[18px] shrink-0" />
          {formatLongDate(now)}
        </p>
        <div className="relative mt-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[27px] leading-tight font-semibold tracking-[-0.02em]">
              {t("pageTitle")}
            </h1>
            <p className="mt-1 text-sm">{greeting}</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <BackgroundPicker {...picker} compact />
            {settingsHref ? (
              <Link
                href={settingsHref}
                aria-label={t("settingsLink")}
                className={cn(
                  NAVY_ICON_BUTTON,
                  "bg-sidebar-foreground/10 flex size-11 shrink-0 items-center justify-center rounded-full backdrop-blur-md",
                )}
              >
                <LayoutGrid aria-hidden className="size-5" />
              </Link>
            ) : null}
          </div>
        </div>
        <div className="relative mt-4">
          <Suspense
            fallback={<Skeleton className="bg-sidebar-foreground/10 h-[84px] w-full rounded-2xl" />}
          >
            <AreaTilesNav ctx={ctx} />
          </Suspense>
        </div>
      </div>

      {/* A rounded crystal card: the chosen scene behind a glass sheen, rim and drop shadow. */}
      <div
        data-overview-hero
        className="text-sidebar-foreground bg-sidebar crystal-panel relative isolate hidden min-h-[190px] min-w-0 flex-col items-start gap-4 overflow-hidden rounded-[26px] px-9 py-8 [--ring:var(--accent)] md:flex lg:flex-row lg:justify-between"
      >
        <div
          aria-hidden="true"
          data-header-background="wide"
          className="pointer-events-none absolute inset-0 -z-10 hidden bg-cover bg-center md:block print:hidden"
          style={{
            backgroundImage: headerBackgroundImage(
              background.selected,
              background.photoUrl,
              "wide",
            ),
          }}
        />
        <div aria-hidden className="crystal-glass pointer-events-none absolute inset-0 -z-10" />
        <div className="flex min-w-0 flex-col gap-1.5 pt-2">
          <h1 className="text-[30px] leading-tight font-semibold tracking-[-0.025em] xl:text-[38px]">
            {greeting}
          </h1>
          <p className="text-lg">{t("greetingSub")}</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2.5">
          <BackgroundPicker {...picker} />
          {settingsHref ? (
            <Link
              href={settingsHref}
              className={cn(
                NAVY_ICON_BUTTON,
                "bg-sidebar-foreground/10 flex h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold backdrop-blur-md",
              )}
            >
              <LayoutGrid aria-hidden className="size-[18px]" />
              {t("settingsLink")}
            </Link>
          ) : null}
        </div>
      </div>
    </>
  );
}
