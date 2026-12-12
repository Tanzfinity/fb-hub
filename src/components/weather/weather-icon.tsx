import type { ReactNode } from "react";
import type { WeatherKind } from "@/core/weather";
import { cn } from "@/lib/utils";

/*
 * Coloured Met Office weather pictures (owner, 12/12/2026): a yellow sun, a soft moon, grey
 * clouds, blue rain, pale-blue snow and an amber bolt. Colours come from the --wx-* tokens in
 * globals.css (light and dark). Drawn on a 24 × 24 grid; always decorative (the label is text).
 */

const CLOUD = "M7 19h10.5a4 4 0 0 0 .7-7.94A5.6 5.6 0 0 0 7.3 9.6 4.7 4.7 0 0 0 7 19z";

function Sun({ x = 12, y = 12, r = 4.2 }: { x?: number; y?: number; r?: number }) {
  const rays = [0, 45, 90, 135, 180, 225, 270, 315].map((a) => {
    const rad = (a * Math.PI) / 180;
    const p = (d: number) => [x + Math.cos(rad) * d, y + Math.sin(rad) * d];
    const [x1, y1] = p(r + 1.6);
    const [x2, y2] = p(r + 3.4);
    return <line key={a} x1={x1} y1={y1} x2={x2} y2={y2} />;
  });
  return (
    <g>
      <g stroke="var(--wx-sun)" strokeWidth={1.7} strokeLinecap="round">
        {rays}
      </g>
      <circle cx={x} cy={y} r={r} fill="var(--wx-sun)" />
    </g>
  );
}

function Moon({ x = 12, y = 12, r = 6.5 }: { x?: number; y?: number; r?: number }) {
  // A crescent: the outer circle less an offset circle.
  return (
    <path
      d={`M${x + r * 0.35} ${y - r} A${r} ${r} 0 1 0 ${x + r} ${y + r * 0.35} A${r * 0.8} ${r * 0.8} 0 0 1 ${x + r * 0.35} ${y - r} z`}
      fill="var(--wx-moon)"
    />
  );
}

function Cloud({ dark = false, lift = 0 }: { dark?: boolean; lift?: number }) {
  return (
    <path
      d={CLOUD}
      transform={lift ? `translate(0 ${-lift})` : undefined}
      fill={dark ? "var(--wx-cloud-dark)" : "var(--wx-cloud)"}
      stroke="var(--wx-cloud-edge)"
      strokeWidth={1}
    />
  );
}

function Drops({ count }: { count: 2 | 3 | 4 }) {
  const xs = { 2: [9.5, 14.5], 3: [8, 12, 16], 4: [7, 10.5, 14, 17.5] }[count];
  return (
    <g stroke="var(--wx-rain)" strokeWidth={1.8} strokeLinecap="round">
      {xs.map((x) => (
        <line key={x} x1={x} y1={18} x2={x - 1.2} y2={21.5} />
      ))}
    </g>
  );
}

function Flakes({ count }: { count: 2 | 3 }) {
  const xs = count === 2 ? [9.5, 14.5] : [8, 12, 16];
  return (
    <g fill="var(--wx-snow)" stroke="var(--wx-snow-edge)" strokeWidth={0.5}>
      {xs.map((x, i) => (
        <circle key={x} cx={x} cy={i % 2 ? 21 : 19.5} r={1.5} />
      ))}
    </g>
  );
}

function Fog() {
  return (
    <g stroke="var(--wx-cloud-dark)" strokeWidth={1.8} strokeLinecap="round">
      <line x1={5} y1={17.5} x2={19} y2={17.5} />
      <line x1={7} y1={21} x2={17} y2={21} />
    </g>
  );
}

function behind(back: ReactNode) {
  return (
    <>
      {back}
      <g transform="translate(3.5 2) scale(0.85)">
        <Cloud />
      </g>
    </>
  );
}

const PICTURES: Record<WeatherKind, () => ReactNode> = {
  sunny: () => <Sun />,
  clearNight: () => <Moon />,
  partlyCloudy: () => behind(<Sun x={8.5} y={8} r={3.4} />),
  partlyCloudyNight: () => behind(<Moon x={9} y={8.5} r={5} />),
  cloudy: () => <Cloud lift={2} />,
  overcast: () => (
    <>
      <g transform="translate(-3 -4) scale(0.8)">
        <Cloud />
      </g>
      <Cloud dark lift={1} />
    </>
  ),
  mist: () => (
    <>
      <Cloud lift={5} />
      <Fog />
    </>
  ),
  fog: () => (
    <>
      <Cloud dark lift={5} />
      <Fog />
    </>
  ),
  drizzle: () => (
    <>
      <Cloud lift={4} />
      <Drops count={2} />
    </>
  ),
  lightShower: () => (
    <>
      <Sun x={7} y={6} r={2.8} />
      <Cloud lift={4} />
      <Drops count={2} />
    </>
  ),
  lightRain: () => (
    <>
      <Cloud lift={4} />
      <Drops count={3} />
    </>
  ),
  heavyShower: () => (
    <>
      <Sun x={7} y={6} r={2.8} />
      <Cloud dark lift={4} />
      <Drops count={4} />
    </>
  ),
  heavyRain: () => (
    <>
      <Cloud dark lift={4} />
      <Drops count={4} />
    </>
  ),
  sleet: () => (
    <>
      <Cloud lift={4} />
      <g stroke="var(--wx-rain)" strokeWidth={1.8} strokeLinecap="round">
        <line x1={8.5} y1={18} x2={7.3} y2={21.5} />
        <line x1={15.5} y1={18} x2={14.3} y2={21.5} />
      </g>
      <circle
        cx={12}
        cy={20}
        r={1.5}
        fill="var(--wx-snow)"
        stroke="var(--wx-snow-edge)"
        strokeWidth={0.5}
      />
    </>
  ),
  hail: () => (
    <>
      <Cloud dark lift={4} />
      <Flakes count={3} />
    </>
  ),
  lightSnow: () => (
    <>
      <Cloud lift={4} />
      <Flakes count={2} />
    </>
  ),
  heavySnow: () => (
    <>
      <Cloud dark lift={4} />
      <Flakes count={3} />
    </>
  ),
  thunder: () => (
    <>
      <Cloud dark lift={4} />
      <path d="M12.8 14.5 9.8 19h2.6l-1.2 4 4.2-5.6h-2.7l1.3-2.9z" fill="var(--wx-bolt)" />
    </>
  ),
};

export function WeatherIcon({ kind, className }: { kind: WeatherKind; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn("size-6 shrink-0 overflow-visible", className)}
      aria-hidden
      focusable="false"
    >
      {PICTURES[kind]()}
    </svg>
  );
}
