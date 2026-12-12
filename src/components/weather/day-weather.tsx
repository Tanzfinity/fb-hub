import { useTranslations } from "next-intl";
import type { DayWeather as Day } from "@/core/weather";
import { WeatherIcon } from "@/components/weather/weather-icon";
import { cn } from "@/lib/utils";

/** Met Office day forecast: coloured picture, then "9° 4°" (high, low). Credit is shown by the page. */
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
        "text-muted-foreground inline-flex items-center gap-1 text-xs font-medium",
        className,
      )}
      title={label}
    >
      {weather.symbol ? <WeatherIcon kind={weather.symbol} /> : null}
      <span aria-hidden className="tabular-nums">
        <span className="text-foreground font-semibold">{temp(weather.max)}</span>{" "}
        {temp(weather.min)}
      </span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
