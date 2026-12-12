import { cookies } from "next/headers";
import { getTranslations } from "next-intl/server";
import { LayoutGrid } from "lucide-react";
import Link from "@/components/ui/link";
import {
  HEADER_BACKGROUNDS,
  HEADER_BACKGROUND_COOKIE,
  headerBackgroundImage,
} from "@/components/brand/header-backgrounds";
import { headerAreas } from "@/components/app-shell/header-areas";
import { headerLabels } from "@/components/app-shell/header-labels";
import { initialsOf } from "@/components/app-shell/initials";
import { buildNav } from "@/components/app-shell/nav-items";
import { loadNeedsYou } from "@/components/app-shell/needs-you-actions";
import { PhoneAreaTiles } from "@/components/app-shell/phone-areas";
import { PropertyName, PropertySelect } from "@/components/app-shell/shell-controls";
import { nowMs } from "@/core/time";
import { timeZone } from "@/i18n/request";
import type { DashCtx } from "./registry";
import { gates } from "./gates";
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

/** "Friday 11/12": the weekday and the date without the year, in London time. */
function phoneDate(date: Date): string {
  const part = (o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", { ...o, timeZone }).format(date);
  return `${part({ weekday: "long" })} ${part({ day: "2-digit", month: "2-digit" })}`;
}

/**
 * The Overview's top, from the approved boards (08/12/2026).
 *
 * Below 768 px (approved phone Overview, owner 12/12/2026): a light greeting, "Friday 11/12 ·
 * {property}" (the property opens the existing picker when there are several, so the shell's
 * property strip is hidden on this page) and "Good evening, Alex.", then the 8 business-area
 * tiles, each opening its sheet. The navy hero and its scene are gone on phones.
 *
 * From 768 px the band draws the person's chosen header background (owner-approved boards,
 * 09/12/2026: nine drawn designs or their own photo, chosen with "Change background" and
 * saved to their account; only they see it. `loadHeaderBackground` falls back to the part 1
 * device cookie until they first save).
 *
 * From 768 px (FINAL-dashboard board, 12/12/2026): a pale blue greeting card (deep blue in dark
 * mode) with the day, date and property, beside the Manager Assistant card from 1280 px; the
 * chosen scene shows faintly behind it.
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
  const [ta, labels] = await Promise.all([getTranslations("app"), headerLabels()]);
  const { current, properties } = ctx.scope;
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
      {/* Phones (approved spec 2026-12-12-phone-overview-design.md): a light greeting with the
          day, date and property (its picker when there are several), then the 8 area tiles. */}
      <div data-phone-overview className="flex flex-col gap-4 md:hidden print:hidden">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-muted-foreground flex min-w-0 items-center gap-2 text-sm font-semibold">
              <span data-overview-date className="shrink-0">
                {phoneDate(now)}
              </span>
              <span aria-hidden>·</span>
              {properties.length > 1 && current ? (
                <PropertySelect
                  orgSlug={ws.organisation.slug}
                  current={current.id}
                  properties={properties}
                  label={ta("propertySelect")}
                  allLabel={ta("allProperties")}
                  allInitials={initialsOf(ws.organisation.name)}
                  scopeAll={ctx.scope.mode === "all"}
                  overviewHref={base}
                />
              ) : (
                <PropertyName name={current?.name ?? ta("noProperties")} />
              )}
            </div>
            <h1 className="mt-1 text-[26px] leading-tight font-extrabold tracking-[-0.02em]">
              {greeting}
            </h1>
          </div>
          {settingsHref ? (
            <Link
              href={settingsHref}
              aria-label={t("settingsLink")}
              className="glass-button text-foreground flex size-11 shrink-0 items-center justify-center rounded-full"
            >
              <LayoutGrid aria-hidden className="size-5" />
            </Link>
          ) : null}
        </div>
        <PhoneAreaTiles
          areas={headerAreas(await buildNav(ws), labels.names)}
          labels={labels}
          load={loadNeedsYou.bind(null, ws.organisation.slug)}
        />
      </div>

      {/* FINAL-dashboard board (12/12/2026): a pale blue greeting card (deep blue in dark mode)
          with the day, date and property, the greeting and its line, and the Change background
          and dashboard settings buttons. The chosen scene stays as a faint picture behind it.
          The picker's frosted button reads the sidebar colour; here that is the text colour. */}
      <div
        data-overview-hero
        className="overview-greeting text-foreground relative isolate hidden h-full min-h-[190px] min-w-0 flex-col items-start justify-between gap-5 overflow-hidden rounded-[24px] px-8 py-7 [--sidebar-foreground:var(--foreground)] md:flex"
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
        <div className="flex min-w-0 flex-col gap-1.5">
          <p data-overview-date className="text-primary text-sm font-semibold">
            {phoneDate(now)}
            {current ? ` · ${current.name}` : ""}
          </p>
          <h1 className="text-[30px] leading-tight font-bold tracking-[-0.025em] xl:text-[36px]">
            {greeting}
          </h1>
          <p className="text-muted-foreground text-base">{t("greetingSub")}</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2.5">
          <BackgroundPicker {...picker} />
          {settingsHref ? (
            <Link
              href={settingsHref}
              className="glass-button text-foreground flex h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold"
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
