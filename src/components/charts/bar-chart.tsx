import { useId } from "react";
import { ChartTable } from "./chart-table";
import {
  BarShade,
  ChartPeriod,
  Grid,
  Shade,
  H,
  PLOT,
  StripePattern,
  W,
  XLabels,
  xOf,
  yOf,
} from "./frame";

export type ChartLabels = {
  /** "Show as a table". */
  toggle: string;
  /** Shown in the table for a missing value. */
  noData: string;
};

/**
 * One value per day as bars over pale ghost tracks (striped chart colour; today solid in the
 * highlight colour). Server-rendered SVG with a summary for
 * screen readers and the same figures as a table.
 */
export function BarChart({
  data,
  max,
  ticks,
  format,
  summary,
  table,
  labels,
  period,
  markMissing = false,
}: {
  data: { label: string; value: number | null; highlight?: boolean }[];
  max: number;
  ticks: number[];
  format: (n: number) => string;
  summary: string;
  table: { caption: string; columns: [string, string] };
  labels: ChartLabels;
  /** The window shown, e.g. "Last 7 days". */
  period?: string;
  /**
   * Tell a missing value from a real 0: a missing day gets a muted dash on the baseline and
   * a 0 a thin baseline bar (opt-in; the summary and table must say which is which in words).
   */
  markMissing?: boolean;
}) {
  const stripes = `bars-${useId().replace(/:/g, "")}`;
  const band = (PLOT.right - PLOT.left) / Math.max(data.length, 1);
  const width = Math.min(22, band * 0.56);
  return (
    <div>
      <ChartPeriod period={period} />
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mx-auto block h-auto max-h-[260px] w-full"
        role="img"
        aria-label={summary}
      >
        <defs>
          <StripePattern id={stripes} />
          <BarShade id={stripes} />
        </defs>
        <Grid ticks={ticks} max={max} format={format} />
        <g aria-hidden>
          {data.map((_, i) => (
            <rect
              key={i}
              data-track
              x={xOf(i, data.length) - width / 2}
              y={PLOT.top}
              width={width}
              height={PLOT.bottom - PLOT.top}
              rx={5}
              className="fill-chart-track"
            />
          ))}
        </g>
        {data.map((d, i) =>
          d.value === null ? (
            markMissing ? (
              <line
                key={i}
                data-missing
                aria-hidden
                x1={xOf(i, data.length) - width / 4}
                x2={xOf(i, data.length) + width / 4}
                y1={PLOT.bottom - 6}
                y2={PLOT.bottom - 6}
                strokeWidth={2}
                strokeLinecap="round"
                className="stroke-muted-foreground"
              />
            ) : null
          ) : (
            <rect
              key={i}
              data-bar
              x={xOf(i, data.length) - width / 2}
              y={yOf(d.value, max)}
              width={width}
              height={Math.max(PLOT.bottom - yOf(d.value, max), d.value > 0 || markMissing ? 2 : 0)}
              rx={5}
              {...(d.highlight
                ? { className: "fill-chart-highlight" }
                : { fill: `url(#${stripes})` })}
            />
          ),
        )}
        {data.map((d, i) =>
          d.value ? (
            <Shade
              key={i}
              id={stripes}
              x={xOf(i, data.length) - width / 2}
              y={yOf(d.value, max)}
              width={width}
              height={PLOT.bottom - yOf(d.value, max)}
              rx={5}
            />
          ) : null,
        )}
        <XLabels labels={data} />
      </svg>
      <ChartTable
        toggle={labels.toggle}
        caption={table.caption}
        columns={table.columns}
        rows={data.map((d) => [d.label, d.value === null ? labels.noData : format(d.value)])}
      />
    </div>
  );
}
