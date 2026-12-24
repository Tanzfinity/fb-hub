import { useTranslations } from "next-intl";
import type { DayWeather as Day } from "@/core/weather";
import { WeatherIcon } from "@/components/weather/weather-icon";
import { cn } from "@/lib/utils";

/**
 * Met Office day forecast: "9° 4°" (high, low), then the picture in a small box, as on the
 * FINAL-rota board. Credit is shown by the page. With no forecast for the day it shows "–"
 * and an empty box, so every day's weather sits in the same place. Inside a narrow
 * `@container/day` (a rota column on a laptop or tablet) the low goes under the high.
 */
export function DayWeather({ weather, className }: { weather: Day | null; className?: string }) {
  const t = useTranslations("weather");
  if (!weather) {
    return (
      <span
        className={cn(
          "text-muted-foreground inline-flex items-center gap-1.5 text-[11px] font-medium",
          className,
        )}
        title={t("noData")}
      >
        <span aria-hidden className="text-[13px] font-bold">
          {t("noTemp")}
        </span>
        <span
          aria-hidden
          className="border-border grid size-[30px] shrink-0 place-items-center rounded-[9px] border border-dashed"
        />
        <span className="sr-only">{t("noData")}</span>
      </span>
    );
  }
  const temp = (v: number | null) => (v === null ? t("noTemp") : t("temp", { value: v }));
  const label = t("label", {
    kind: weather.symbol ? t(`kinds.${weather.symbol}`) : t("unknownKind"),
    max: weather.max ?? t("noTemp"),
    min: weather.min ?? t("noTemp"),
  });
  const wind = weather.windy
    ? weather.windy.gust !== null
      ? t("windGusts", { gust: weather.windy.gust })
      : t("windSpeed", { wind: weather.windy.wind ?? 0 })
    : null;
  const picture = weather.windy ? "windy" : weather.symbol;
  const full = wind ? `${label} ${wind}` : label;
  return (
    <span
      className={cn(
        "text-muted-foreground inline-flex items-center gap-1.5 text-[11px] font-medium",
        className,
      )}
      title={full}
    >
      <span
        aria-hidden
        className="inline-flex items-baseline gap-1 tabular-nums @max-[160px]/day:flex-col @max-[160px]/day:items-end @max-[160px]/day:gap-0 @max-[160px]/day:leading-[15px] @max-[126px]/day:items-start"
      >
        <b className="text-foreground text-[13px] font-bold">{temp(weather.max)}</b>
        <span>{temp(weather.min)}</span>
      </span>
      <span
        aria-hidden
        className={cn(
          "border-border grid size-[30px] shrink-0 place-items-center rounded-[9px] border",
          picture ? "bg-surface" : "border-dashed",
        )}
      >
        {picture ? <WeatherIcon kind={picture} /> : null}
      </span>
      <span className="sr-only">{full}</span>
    </span>
  );
}
