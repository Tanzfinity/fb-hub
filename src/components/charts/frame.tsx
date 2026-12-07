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

/** Day labels under the plot; the highlighted one (today) is bold and teal. */
export function XLabels({ labels }: { labels: { label: string; highlight?: boolean }[] }) {
  return (
    <g aria-hidden>
      {labels.map((l, i) => (
        <text
          key={i}
          x={xOf(i, labels.length)}
          y={H - 4}
          textAnchor="middle"
          className={cn(
            "text-[10px]",
            l.highlight ? "fill-accent-text font-bold" : "fill-muted-foreground",
          )}
        >
          {l.label}
        </text>
      ))}
    </g>
  );
}
