import { cn } from "@/lib/utils";

/** Shared geometry for the 330 × 190 dashboard charts (SVG user units). */
export const W = 330;
export const H = 190;
export const PLOT = { left: 34, right: 324, top: 10, bottom: 168 } as const;

/** Vertical position of a value on a 0…max axis. */
export const yOf = (value: number, max: number) =>
  PLOT.bottom - (Math.min(Math.max(value, 0), max) / max) * (PLOT.bottom - PLOT.top);

/** Centre of the i-th of n bands across the plot. */
export const xOf = (i: number, n: number) => PLOT.left + ((PLOT.right - PLOT.left) / n) * (i + 0.5);

/** Gridlines with their labels on the left. Decorative: the table carries the figures. */
export function Grid({
  ticks,
  max,
  format,
}: {
  ticks: number[];
  max: number;
  format: (n: number) => string;
}) {
  return (
    <g aria-hidden>
      {ticks.map((t) => (
        <g key={t}>
          <line
            x1={PLOT.left}
            x2={PLOT.right}
            y1={yOf(t, max)}
            y2={yOf(t, max)}
            className="stroke-border"
            strokeWidth={1}
          />
          <text
            x={PLOT.left - 6}
            y={yOf(t, max) + 3}
            textAnchor="end"
            className="fill-muted-foreground text-[10px]"
          >
            {format(t)}
          </text>
        </g>
      ))}
    </g>
  );
}

/** Day labels under the plot; the highlighted one (today) sits on a turquoise pill. */
export function XLabels({ labels }: { labels: { label: string; highlight?: boolean }[] }) {
  return (
    <g aria-hidden>
      {labels.map((l, i) => {
        const x = xOf(i, labels.length);
        const w = l.label.length * 6 + 12;
        return (
          <g key={i}>
            {l.highlight ? (
              <rect x={x - w / 2} y={H - 16} width={w} height={15} rx={7.5} className="fill-hero" />
            ) : null}
            <text
              x={x}
              y={H - 5}
              textAnchor="middle"
              className={cn(
                "text-[10px]",
                l.highlight ? "fill-hero-foreground font-bold" : "fill-muted-foreground",
              )}
            >
              {l.label}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/** Diagonal stripes in the chart colour: the fill for ordinary bars. */
export function StripePattern({ id }: { id: string }) {
  return (
    <pattern
      id={id}
      width={8}
      height={8}
      patternUnits="userSpaceOnUse"
      patternTransform="rotate(45)"
    >
      <rect width={8} height={8} className="fill-chart-line" />
      <rect width={2} height={8} className="fill-foreground" opacity={0.18} />
    </pattern>
  );
}

/** The light and the side of a solid bar, over its own colour (computer screens, `raised.css`). */
export function BarShade({ id }: { id: string }) {
  return (
    <>
      <linearGradient id={`${id}-side`}>
        <stop offset="80%" stopOpacity={0} />
        <stop offset="80%" stopOpacity={0.3} />
      </linearGradient>
      <linearGradient id={`${id}-light`} x2="0" y2="1">
        <stop stopColor="#fff" stopOpacity={0.36} />
        <stop offset="50%" stopColor="#fff" stopOpacity={0} />
        <stop offset="50%" stopOpacity={0} />
        <stop offset="100%" stopOpacity={0.12} />
      </linearGradient>
    </>
  );
}

/** Hidden on phones, on paper and for people who ask for more contrast. */
export const SHADE = "raise-shade max-md:hidden print:hidden";

/** The shade of one bar, in exactly the bar's own place. Nothing on a bar under 8 units. */
export function Shade({
  id,
  ...bar
}: {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rx: number;
}) {
  if (bar.height < 8) return null;
  return (
    <g data-shade aria-hidden className={SHADE}>
      <rect {...bar} fill={`url(#${id}-light)`} />
      <rect {...bar} fill={`url(#${id}-side)`} />
    </g>
  );
}

/** The window the chart covers (Today, Last 7 days, Next 7 days), as a pale turquoise pill. */
export function ChartPeriod({ period }: { period?: string }) {
  return period ? (
    <p className="bg-tint text-tint-foreground mb-2 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold">
      {period}
    </p>
  ) : null;
}
