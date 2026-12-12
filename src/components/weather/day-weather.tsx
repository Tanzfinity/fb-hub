import { useTranslations } from "next-intl";
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudHail,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudRainWind,
  CloudSnow,
  CloudSun,
  Cloudy,
  Moon,
  Snowflake,
  Sun,
  type LucideIcon,
} from "lucide-react";
import type { DayWeather as Day, WeatherKind } from "@/core/weather";
import { cn } from "@/lib/utils";

const ICONS: Record<WeatherKind, LucideIcon> = {
  clearNight: Moon,
  sunny: Sun,
  partlyCloudyNight: CloudMoon,
  partlyCloudy: CloudSun,
  mist: CloudFog,
  fog: CloudFog,
  cloudy: Cloud,
  overcast: Cloudy,
  lightShower: CloudDrizzle,
  drizzle: CloudDrizzle,
  lightRain: CloudRain,
  heavyShower: CloudRainWind,
  heavyRain: CloudRainWind,
  sleet: CloudHail,
  hail: CloudHail,
  lightSnow: CloudSnow,
  heavySnow: Snowflake,
  thunder: CloudLightning,
};

/** Met Office day forecast: symbol, then "9° 4°" (high, low). Credit is shown by the page. */
export function DayWeather({ weather, className }: { weather: Day; className?: string }) {
  const t = useTranslations("weather");
  const Icon = weather.symbol ? ICONS[weather.symbol] : null;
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
      {Icon ? <Icon className="size-4 shrink-0" aria-hidden /> : null}
      <span aria-hidden className="tabular-nums">
        <span className="text-foreground font-semibold">{temp(weather.max)}</span>{" "}
        {temp(weather.min)}
      </span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
