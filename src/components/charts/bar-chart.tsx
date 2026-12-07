import { cn } from "@/lib/utils";
import { ChartTable } from "./chart-table";
import { Grid, H, PLOT, W, XLabels, xOf, yOf } from "./frame";

export type ChartLabels = {
  /** "Show as a table". */
  toggle: string;
  /** Shown in the table for a missing value. */
  noData: string;
};

/**
 * One value per day as bars (navy; today in teal). Server-rendered SVG with a summary for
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
}: {
  data: { label: string; value: number | null; highlight?: boolean }[];
  max: number;
  ticks: number[];
  format: (n: number) => string;
  summary: string;
  table: { caption: string; columns: [string, string] };
  labels: ChartLabels;
}) {
  const band = (PLOT.right - PLOT.left) / Math.max(data.length, 1);
  const width = Math.min(22, band * 0.56);
  return (
    <div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mx-auto block h-auto max-h-[260px] w-full"
        role="img"
        aria-label={summary}
      >
        <Grid ticks={ticks} max={max} format={format} />
        {data.map((d, i) =>
          d.value === null ? null : (
            <rect
              key={i}
              data-bar
              x={xOf(i, data.length) - width / 2}
              y={yOf(d.value, max)}
              width={width}
              height={Math.max(PLOT.bottom - yOf(d.value, max), d.value > 0 ? 2 : 0)}
              rx={5}
              className={cn(d.highlight ? "fill-accent" : "fill-foreground")}
            />
          ),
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
