import { useId } from "react";
import { ChartTable } from "./chart-table";
import type { ChartLabels } from "./bar-chart";
import { BarShade, Grid, H, PLOT, Shade, W, XLabels, xOf, yOf } from "./frame";

const TONE = {
  base: "fill-chart-highlight",
  accent: "fill-chart-line",
  sea: "fill-sea-glass",
} as const;

/** Swatch for a legend entry: text always names the series. */
export function LegendSwatch({ tone }: { tone: keyof typeof TONE }) {
  return (
    <svg viewBox="0 0 10 10" className="size-2.5 shrink-0" aria-hidden>
      <rect width={10} height={10} rx={3} className={TONE[tone]} />
    </svg>
  );
}

/** Several values per day side by side (for example rooms occupied, arriving and departing). */
export function GroupedBarChart({
  series,
  data,
  max,
  ticks,
  format,
  summary,
  table,
  labels,
}: {
  series: { key: string; label: string; tone: keyof typeof TONE }[];
  data: { label: string; values: Record<string, number>; highlight?: boolean }[];
  max: number;
  ticks: number[];
  format: (n: number) => string;
  summary: string;
  table: { caption: string; firstColumn: string };
  labels: ChartLabels;
}) {
  const shade = `shade-${useId().replace(/:/g, "")}`;
  const band = (PLOT.right - PLOT.left) / Math.max(data.length, 1);
  const bar = Math.min(8, (band * 0.7) / series.length);
  const gap = 1.5;
  const group = series.length * bar + (series.length - 1) * gap;
  return (
    <div>
      <ul className="text-muted-foreground mb-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
        {series.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <LegendSwatch tone={s.tone} />
            {s.label}
          </li>
        ))}
      </ul>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mx-auto block h-auto max-h-[260px] w-full"
        role="img"
        aria-label={summary}
      >
        <defs>
          <BarShade id={shade} />
        </defs>
        <Grid ticks={ticks} max={max} format={format} />
        {data.map((d, i) =>
          series.map((s, k) => {
            const v = d.values[s.key] ?? 0;
            return (
              <rect
                key={`${i}-${s.key}`}
                data-bar
                x={xOf(i, data.length) - group / 2 + k * (bar + gap)}
                y={yOf(v, max)}
                width={bar}
                height={Math.max(PLOT.bottom - yOf(v, max), v > 0 ? 2 : 0)}
                rx={2}
                className={TONE[s.tone]}
              />
            );
          }),
        )}
        {data.map((d, i) =>
          series.map((s, k) => (
            <Shade
              key={`${i}-${s.key}`}
              id={shade}
              x={xOf(i, data.length) - group / 2 + k * (bar + gap)}
              y={yOf(d.values[s.key] ?? 0, max)}
              width={bar}
              height={PLOT.bottom - yOf(d.values[s.key] ?? 0, max)}
              rx={2}
            />
          )),
        )}
        <XLabels labels={data} />
      </svg>
      <ChartTable
        toggle={labels.toggle}
        caption={table.caption}
        columns={[table.firstColumn, ...series.map((s) => s.label)]}
        rows={data.map((d) => [d.label, ...series.map((s) => format(d.values[s.key] ?? 0))])}
      />
    </div>
  );
}
