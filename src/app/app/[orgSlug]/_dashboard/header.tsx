import { cookies } from "next/headers";
import { getTranslations } from "next-intl/server";
import { ArrowRight, LayoutGrid, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AiLabel } from "@/components/assistant/ai-label";
import Link from "@/components/ui/link";
import {
  HEADER_BACKGROUNDS,
  HEADER_BACKGROUND_COOKIE,
  headerBackgroundImage,
} from "@/components/brand/header-backgrounds";
import { initialsOf } from "@/components/app-shell/initials";
import { PropertyName, PropertySelect } from "@/components/app-shell/shell-controls";
import { nowMs } from "@/core/time";
import { timeZone } from "@/i18n/request";
import type { DashCtx } from "./registry";
import { gates } from "./gates";
import { BackgroundPicker, type BackgroundPickerLabels } from "./background-picker";
import { loadHeaderBackground } from "./header-background";
import { AssistantSummary } from "./assistant-summary";
import { ComingUpPanel } from "./coming-up";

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
 * From 768 px (landing style, board APP1, owner 13/12/2026): one hero with the greeting, the
 * Manager Assistant's summary and buttons and the clear-glass "Coming up today" panel; the
 * chosen scene shows faintly behind it.
 *
 * Change background and the dashboard settings link (for people who could see it) sit above
 * the hero from 768 px (owner, 21/12/2026). The Ask Manager Assistant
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
  // The Manager Assistant's summary and buttons join the hero when its card is on the layout.
  const assistant = ctx.heroAssistant ? { briefing: gates.briefings(ws) } : null;
  const [ta, tac, tas] = await Promise.all([
    getTranslations("app"),
    getTranslations("app.dashboard.assistantCard"),
    getTranslations("assistant"),
  ]);
  // Awaited here (not a nested async component) so the hero draws in one pass; its loaders are
  // request-cached and shared with the Today's Plan card.
  const comingUp = await ComingUpPanel({ ctx });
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
          day, date and property (its picker when there are several). Since the minimal manager
          phone (board MP1, 18/12/2026) the area tiles are gone; More holds every page. */}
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
      </div>

      {/* From 768 px: Change background and the dashboard settings sit as small, quiet controls
          right-aligned above the hero (owner, 21/12/2026), so the hero itself stays short. */}
      <div className="hidden min-w-0 flex-col gap-2.5 md:flex">
        <div data-overview-controls className="flex flex-wrap justify-end gap-2 print:hidden">
          <BackgroundPicker {...picker} />
          {settingsHref ? (
            <Link
              href={settingsHref}
              className="glass-button text-muted-foreground hover:text-foreground flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold"
            >
              <LayoutGrid aria-hidden className="size-4" />
              {t("settingsLink")}
            </Link>
          ) : null}
        </div>

        {/* Landing style hero (board APP1, owner 13/12/2026): the white-to-mist hero with the day
            and property as a small capital kicker, the greeting with its name in the gradient,
            the Manager Assistant's summary and buttons (when that card is on the person's layout)
            and the Practice mode line. On the right (from 1024 px), the clear-glass "Coming up
            today" panel. The chosen scene stays faintly behind. Made shorter on 21/12/2026. */}
        <div
          data-overview-hero
          className="overview-hero shadow-card relative isolate flex min-w-0 flex-col gap-4 overflow-hidden rounded-[24px] border border-(--card-edge) bg-(image:--hero-wash) px-7 py-5 [--sidebar-foreground:var(--foreground)] lg:flex-row lg:items-center lg:justify-between lg:gap-6"
        >
          <div
            aria-hidden="true"
            data-header-background="wide"
            className="pointer-events-none absolute inset-0 -z-10 hidden bg-cover bg-center opacity-10 md:block print:hidden"
            style={{
              backgroundImage: headerBackgroundImage(
                background.selected,
                background.photoUrl,
                "wide",
              ),
            }}
          />
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex min-w-0 flex-col gap-1.5">
              <p
                data-overview-date
                className="text-accent-text text-xs font-bold tracking-[0.12em] uppercase"
              >
                {phoneDate(now)}
                {current ? ` · ${current.name}` : ""}
              </p>
              <h1 className="text-[30px] leading-[1.1] font-extrabold tracking-[-0.03em] break-words xl:text-[38px]">
                {greeting.slice(0, greeting.lastIndexOf(" ") + 1)}
                <span
                  data-gradient-word="true"
                  className="bg-(image:--gradient-word) bg-clip-text text-transparent forced-colors:text-[CanvasText]"
                >
                  {greeting.slice(greeting.lastIndexOf(" ") + 1)}
                </span>
              </h1>
              <p className="text-muted-foreground max-w-[36rem] text-base">
                {assistant ? <AssistantSummary ctx={ctx} /> : t("greetingSub")}
              </p>
            </div>
            {assistant ? (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  {assistant.briefing ? (
                    <Button size="lg" asChild className="min-h-11">
                      <Link href={`${base}/briefings`}>
                        {tac("openBriefing")}
                        <ArrowRight aria-hidden />
                      </Link>
                    </Button>
                  ) : null}
                  <Button variant="assistant" size="lg" asChild className="min-h-11">
                    <Link href={`${base}/assistant`}>
                      <Sparkles aria-hidden className="size-4!" />
                      {assistant.briefing ? t("askAssistant") : tac("openAssistant")}
                      <AiLabel label={tas("aiLabel")} />
                    </Link>
                  </Button>
                </div>
                <p className="text-muted-foreground text-sm">{tac("practiceLine")}</p>
              </div>
            ) : null}
          </div>
          <div className="min-w-0 lg:w-[360px] lg:shrink-0 xl:w-[400px]">{comingUp}</div>
        </div>
      </div>
    </>
  );
}
