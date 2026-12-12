import type { ReactNode } from "react";
import type { WeatherKind } from "@/core/weather";
import { cn } from "@/lib/utils";

/*
 * Met Office weather pictures drawn as on the FINAL-rota board (owner, 12/12/2026): outlined
 * shapes with soft fills: a yellow sun, grey-blue clouds, blue rain. Colours come from the
 * --wx-* tokens in globals.css (light, dark and print paper). 24 × 24 grid; decorative only
 * (the forecast is also given as text).
 */

const CLOUD = "M7 18a4.5 4.5 0 0 1 .5-9A5.5 5.5 0 0 1 18 10a4 4 0 0 1 0 8z";
const RAIN_CLOUD = "M7 15a4 4 0 0 1 .5-8A5 5 0 0 1 17 8a3.5 3.5 0 0 1 0 7z";

const Sun = () => (
  <>
    <circle cx="12" cy="12" r="4.5" fill="var(--wx-sun-fill)" stroke="var(--wx-sun-stroke)" />
    <path
      d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"
      stroke="var(--wx-sun-stroke)"
    />
  </>
);

const SmallSun = () => (
  <>
    <circle cx="8" cy="7" r="3" fill="var(--wx-sun-fill)" stroke="var(--wx-sun-stroke)" />
    <path d="M8 1.5v1.2M2.5 7h1.2M4.1 3.1l.9.9M11.9 3.1l-.9.9" stroke="var(--wx-sun-stroke)" />
  </>
);

const Moon = ({ small = false }: { small?: boolean }) => (
  <path
    d={
      small
        ? "M10 2.5a4.5 4.5 0 1 0 4.5 6 3.6 3.6 0 0 1-4.5-6z"
        : "M14 3a9 9 0 1 0 7 13A7 7 0 0 1 14 3z"
    }
    fill="var(--wx-moon)"
    stroke="var(--wx-cloud-stroke)"
  />
);

const Cloud = ({ fill = "var(--wx-cloud-fill)" }: { fill?: string }) => (
  <path d={CLOUD} fill={fill} stroke="var(--wx-cloud-stroke)" />
);

const RainCloud = () => (
  <path d={RAIN_CLOUD} fill="var(--wx-rain-cloud)" stroke="var(--wx-cloud-stroke)" />
);

const Drops = ({ d }: { d: string }) => <path d={d} stroke="var(--wx-rain)" />;
const Flakes = ({ cs }: { cs: number[][] }) => (
  <>
    {cs.map(([x, y]) => (
      <circle
        key={`${x}-${y}`}
        cx={x}
        cy={y}
        r="1.1"
        fill="var(--wx-snow)"
        stroke="var(--wx-snow)"
      />
    ))}
  </>
);
const Fog = () => <path d="M5 21h14M7 18h10" stroke="var(--wx-cloud-stroke)" />;

export type WeatherPicture = WeatherKind | "windy";

const PICTURES: Record<WeatherPicture, () => ReactNode> = {
  windy: () => (
    <path d="M3 9h11a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 17h7" stroke="var(--wx-cloud-stroke)" />
  ),
  sunny: () => <Sun />,
  clearNight: () => <Moon />,
  partlyCloudy: () => (
    <>
      <SmallSun />
      <Cloud />
    </>
  ),
  partlyCloudyNight: () => (
    <>
      <Moon small />
      <Cloud />
    </>
  ),
  cloudy: () => <Cloud />,
  overcast: () => <Cloud fill="var(--wx-rain-cloud)" />,
  mist: () => (
    <>
      <RainCloud />
      <Fog />
    </>
  ),
  fog: () => (
    <>
      <RainCloud />
      <Fog />
    </>
  ),
  drizzle: () => (
    <>
      <RainCloud />
      <Drops d="M10 18l-.6 2M14 18l-.6 2" />
    </>
  ),
  lightShower: () => (
    <>
      <SmallSun />
      <RainCloud />
      <Drops d="M10 18l-1 3M14 18l-1 3" />
    </>
  ),
  lightRain: () => (
    <>
      <RainCloud />
      <Drops d="M10 18l-1 3M14 18l-1 3" />
    </>
  ),
  heavyShower: () => (
    <>
      <SmallSun />
      <RainCloud />
      <Drops d="M9 18l-1 3M13 18l-1 3M17 18l-1 3" />
    </>
  ),
  heavyRain: () => (
    <>
      <RainCloud />
      <Drops d="M9 18l-1 3M13 18l-1 3M17 18l-1 3" />
    </>
  ),
  sleet: () => (
    <>
      <RainCloud />
      <Drops d="M9 18l-1 3M17 18l-1 3" />
      <Flakes cs={[[13, 19.5]]} />
    </>
  ),
  hail: () => (
    <>
      <RainCloud />
      <Flakes
        cs={[
          [9, 19],
          [13, 20.5],
          [17, 19],
        ]}
      />
    </>
  ),
  lightSnow: () => (
    <>
      <RainCloud />
      <Flakes
        cs={[
          [10, 19.5],
          [14, 19.5],
        ]}
      />
    </>
  ),
  heavySnow: () => (
    <>
      <RainCloud />
      <Flakes
        cs={[
          [9, 19],
          [13, 20.5],
          [17, 19],
        ]}
      />
    </>
  ),
  thunder: () => (
    <>
      <RainCloud />
      <path d="M13 15l-3 4h3l-1.5 4" stroke="var(--wx-bolt)" />
    </>
  ),
};

export function WeatherIcon({ kind, className }: { kind: WeatherPicture; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("size-5 shrink-0", className)}
      aria-hidden
      focusable="false"
    >
      {PICTURES[kind]()}
    </svg>
  );
}
