import { Suspense } from "react";
import { cookies } from "next/headers";
import { getTranslations } from "next-intl/server";
import {
  HEADER_BACKGROUND_COOKIE,
  headerBackgroundImage,
} from "@/components/brand/header-backgrounds";
import { PageHelp } from "@/components/help/page-help";
import { Skeleton } from "@/components/ui/feedback";
import { CustomiseButton } from "@/components/workspace/customise-board";
import { nowMs } from "@/core/time";
import { timeZone } from "@/i18n/request";
import { cn } from "@/lib/utils";
import {
  loadChecksToday,
  loadForecasts,
  loadHealth,
  loadShiftsToday,
  type Loaded,
} from "../_dashboard/data";
import { gates } from "../_dashboard/gates";
import { loadHeaderBackground } from "../_dashboard/header-background";
import { overallHealth } from "../_dashboard/health";
import { healthAreas } from "../_dashboard/health-panel";
import { checksDone } from "../_dashboard/phone-today-shape";
import type { DashCtx } from "../_dashboard/registry";
import { coversByDay, shiftCounts } from "../_dashboard/shape";
import type { Band } from "./cards";

export function dayPeriod(date: Date): "morning" | "afternoon" | "evening" {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone }).format(date),
  );
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

/** "Wednesday 23 December" in London. */
const longDate = (date: Date) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone })
    .format(date)
    .replace(",", "");

type FigureKey = "onShift" | "checks" | "covers" | "health";
/** The words of a figure, or null when there is nothing to count yet. */
type Read = (ctx: DashCtx) => Promise<Loaded<{ value: string; whole?: string } | null>>;

const over = <T, R>(r: Loaded<T>, f: (data: T) => R): Loaded<R> =>
  r.error ? { data: null, error: r.error } : ({ data: f(r.data as T), error: null } as Loaded<R>);

/** `short`: its name on a phone, under `app.home.figures`. */
export const FIGURES: {
  key: FigureKey;
  short: "onShiftShort" | "checksShort" | "coversShort" | "health";
  visible: (ctx: DashCtx) => boolean;
  read: Read;
}[] = [
  {
    key: "onShift",
    short: "onShiftShort",
    visible: ({ ws }) => gates.shifts(ws),
    read: async ({ ws, scope, today }) =>
      over(await loadShiftsToday(ws, scope, today), (d) => {
        const c = shiftCounts(d.shifts, d.entries, d.now, d.timeOn, d);
        return { value: String(c.onShiftNow), whole: String(c.onRotaToday) };
      }),
  },
  {
    key: "checks",
    short: "checksShort",
    visible: ({ ws }) => gates.checksToday(ws),
    read: async ({ ws, scope }) =>
      over(await loadChecksToday(ws, scope), (rows) => {
        const c = checksDone(rows);
        return { value: String(c.done), whole: String(c.total) };
      }),
  },
  {
    key: "covers",
    short: "coversShort",
    visible: ({ ws }) => gates.covers(ws),
    read: async ({ ws, scope, today }) =>
      over(await loadForecasts(ws, scope, today), (rows) => {
        const { covers } = coversByDay(rows, [today])[0];
        return covers === null ? null : { value: String(covers) };
      }),
  },
  {
    key: "health",
    short: "health",
    visible: ({ ws }) => healthAreas(ws).length > 0,
    read: async ({ ws, scope }) =>
      over(await loadHealth(ws, scope), (areas) => {
        const { score } = overallHealth(areas);
        return score === null ? null : { value: `${score}%` };
      }),
  },
];

const VALUE = "text-[32px] leading-[1.45] font-bold tracking-[-0.02em] whitespace-nowrap";

async function FigureValue({ ctx, read }: { ctx: DashCtx; read: Read }) {
  const [t, figure] = await Promise.all([getTranslations("app.home.figures"), read(ctx)]);
  if (figure.error)
    return (
      <span className="flex min-h-[46px] flex-wrap items-center gap-x-2 font-semibold">
        {t("unavailable")}
        {/* A plain link: a full page load, so nothing kept from the failed one is reused. */}
        <a href={`/app/${ctx.ws.organisation.slug}`} className="underline underline-offset-4">
          {t("retry")}
        </a>
      </span>
    );
  const d = figure.data;
  if (!d) return <span className="flex min-h-[46px] items-center font-semibold">{t("none")}</span>;
  return (
    <span className={VALUE}>{d.whole ? t("of", { part: d.value, whole: d.whole }) : d.value}</span>
  );
}

/**
 * The top of Home, exactly as the owner's picture (design 2026-12-23, section 5): the greeting and
 * date, Customise, and four plain figures on the Sunrise colours, straight under the header and
 * across the page. A person who chose their own picture gets white text on it instead. A figure
 * the person may not see is left out. From 768 px: a phone has the header, the tiles and the
 * figures card instead (phone-home.tsx).
 */
export async function HomeBand({ ctx, band }: { ctx: DashCtx; band: Band }) {
  const { ws } = ctx;
  const [t, tp, th, picture] = await Promise.all([
    getTranslations("app.home"),
    getTranslations("app.dashboard"),
    getTranslations("app.dashboard.health"),
    band === "picture"
      ? cookies().then((c) => loadHeaderBackground(ws, c.get(HEADER_BACKGROUND_COOKIE)?.value))
      : null,
  ]);
  const now = new Date(nowMs());
  const period = tp(`periods.${dayPeriod(now)}`);
  const name = (ws.user.fullName ?? "").trim().split(/\s+/)[0] ?? "";
  const figures = FIGURES.filter((f) => f.visible(ctx));
  const line = picture ? "border-white/30" : "border-foreground/20";

  return (
    <div
      data-home-band={band}
      className={cn(
        "relative isolate -mx-8 -mt-[26px] px-8 pt-[26px] pb-7 max-md:hidden",
        picture ? "text-white" : "text-foreground bg-(image:--home-band)",
      )}
    >
      {picture ? (
        <div
          aria-hidden
          className="bg-sidebar absolute inset-0 -z-10 bg-cover bg-center"
          style={{
            backgroundImage: headerBackgroundImage(picture.selected, picture.photoUrl, "wide"),
          }}
        />
      ) : null}
      {/* The "?" sits between the greeting and Customise, so Customise keeps its place. */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-[1_1_320px]">
          <h1 className="text-[32px] leading-[1.15] font-bold tracking-[-0.02em] break-words">
            {name ? t("greeting", { period, name }) : t("greetingNoName", { period })}
          </h1>
          <p className="mt-1 leading-[1.45]">{longDate(now)}</p>
        </div>
        <PageHelp />
        <CustomiseButton />
      </div>
      {figures.length ? (
        <dl aria-label={t("figures.label")} className="mt-[22px] flex">
          {figures.map((f, i) => (
            <div
              key={f.key}
              data-figure={f.key}
              className={cn(
                "flex min-w-0 flex-1 flex-col-reverse justify-end px-4 py-1 lg:px-6",
                i === 0 ? "pl-0 lg:pl-0" : cn("border-l", line),
              )}
            >
              <dt className="leading-[1.45]">
                {t(`figures.${f.key}`)}
                {f.key === "health" ? <span className="sr-only">. {th("disclaimer")}</span> : null}
              </dt>
              <dd title={f.key === "health" ? th("disclaimer") : undefined}>
                <Suspense
                  fallback={
                    <span className="flex h-[46px] items-center">
                      <Skeleton className="h-6 w-16" />
                    </span>
                  }
                >
                  <FigureValue ctx={ctx} read={f.read} />
                </Suspense>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}
