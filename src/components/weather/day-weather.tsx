import { useTranslations } from "next-intl";
import type { DayWeather as Day } from "@/core/weather";
import { WeatherIcon } from "@/components/weather/weather-icon";
import { cn } from "@/lib/utils";

/** Met Office day forecast: "9° 4°" (high, low), then the picture in a small box, as on the FINAL-rota board. Credit is shown by the page. */
export function DayWeather({ weather, className }: { weather: Day; className?: string }) {
  const t = useTranslations("weather");
  const temp = (v: number | null) => (v === null ? t("noTemp") : t("temp", { value: v }));
  const label = t("label", {
    kind: weather.symbol ? t(`kinds.${weather.symbol}`) : t("unknownKind"),
    max: weather.max ?? t("noTemp"),
    min: weather.min ?? t("noTemp"),
  });
  return (
    <span
      className={cn(
        "text-muted-foreground inline-flex items-center gap-1.5 text-[11px] font-medium",
        className,
      )}
      title={label}
    >
      <span aria-hidden className="tabular-nums">
        <b className="text-foreground text-[13px] font-bold">{temp(weather.max)}</b>{" "}
        {temp(weather.min)}
      </span>
      {weather.symbol ? (
        <span
          aria-hidden
          className="bg-surface border-border grid size-[30px] shrink-0 place-items-center rounded-[9px] border"
        >
          <WeatherIcon kind={weather.symbol} />
        </span>
      ) : null}
      <span className="sr-only">{label}</span>
    </span>
  );
}
