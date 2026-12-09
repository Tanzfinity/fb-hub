import { useId } from "react";
import { ChartTable } from "./chart-table";
import type { ChartLabels } from "./bar-chart";
import { ChartPeriod, Grid, H, PLOT, W, XLabels, xOf, yOf } from "./frame";

/**
 * One value per day as a line in the chart colour with a soft area under it. Days with no
 * value break the line. An optional callout names one point (for example "202 today"); an
 * optional limit draws a dashed red line with its label (for example "Limit 8°C"). The line is
 * decorative, so the `summary` must state the limit in words. `tone="covers"` draws it in the
 * covers blue (the covers chart; no yellow anywhere in the app).
 */
export function LineChart({
  data,
  max,
  ticks,
  format,
  summary,
  table,
  labels,
  area,
  callout,
  limit,
  period,
  tone = "line",
}: {
  data: { label: string; value: number | null; highlight?: boolean }[];
  max: number;
  ticks: number[];
  format: (n: number) => string;
  summary: string;
  table: { caption: string; columns: [string, string] };
  labels: ChartLabels;
  area?: true;
  callout?: { index: number; text: string };
  limit?: { value: number; label: string };
  /** The window shown, e.g. "Last 7 days". */
  period?: string;
  tone?: "line" | "covers";
}) {
  const colour = tone === "covers" ? "chart-covers" : "chart-line";
  const gradient = `line-area-${useId().replace(/:/g, "")}`;
  const pts = data.map((d, i) =>
    d.value === null ? null : { x: xOf(i, data.length), y: yOf(d.value, max), i },
  );
  // Runs of consecutive known points, each drawn as one smooth path.
  const runs: { x: number; y: number; i: number }[][] = [];
  for (const p of pts) {
    if (!p) runs.push([]);
    else (runs.at(-1) ?? runs[runs.push([]) - 1]).push(p);
  }
  const curve = (run: { x: number; y: number }[]) =>
    run
      .map((p, k) => {
        if (k === 0) return `M${p.x} ${p.y}`;
        const prev = run[k - 1];
        const mid = (p.x - prev.x) / 2;
        return `C${prev.x + mid} ${prev.y} ${p.x - mid} ${p.y} ${p.x} ${p.y}`;
      })
      .join(" ");
  const c = callout && pts[callout.index] ? pts[callout.index]! : null;
  const boxW = callout ? Math.max(48, callout.text.length * 6 + 14) : 0;
  const boxX = c ? Math.min(Math.max(c.x - boxW / 2, PLOT.left), W - boxW - 2) : 0;
  const boxY = c ? Math.max(c.y - 30, 0) : 0;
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
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop
              offset="0"
              stopColor={`var(--${colour})`}
              stopOpacity={tone === "covers" ? 0.4 : 0.28}
            />
            <stop offset="1" stopColor={`var(--${colour})`} stopOpacity={0} />
          </linearGradient>
        </defs>
        <Grid ticks={ticks} max={max} format={format} />
        {limit ? (
          <g aria-hidden>
            <line
              data-limit
              x1={PLOT.left}
              x2={PLOT.right}
              y1={yOf(limit.value, max)}
              y2={yOf(limit.value, max)}
              className="stroke-danger"
              strokeWidth={1.5}
              strokeDasharray="5 4"
            />
            <text
              x={PLOT.right}
              y={yOf(limit.value, max) - 4}
              textAnchor="end"
              className="fill-danger text-[12px] font-bold"
            >
              {limit.label}
            </text>
          </g>
        ) : null}
        {runs
          .filter((r) => r.length > 0)
          .map((run, k) => (
            <g key={k}>
              {area && run.length > 1 ? (
                <path
                  d={`${curve(run)} L${run.at(-1)!.x} ${PLOT.bottom} L${run[0].x} ${PLOT.bottom}Z`}
                  fill={`url(#${gradient})`}
                />
              ) : null}
              <path
                d={curve(run)}
                fill="none"
                className={tone === "covers" ? "stroke-chart-covers" : "stroke-chart-line"}
                strokeWidth={2.5}
              />
            </g>
          ))}
        {pts.map((p) =>
          p ? (
            <circle
              key={p.i}
              data-point
              cx={p.x}
              cy={p.y}
              r={c && c.i === p.i ? 5 : 4}
              className={
                c && c.i === p.i
                  ? "fill-primary"
                  : tone === "covers"
                    ? "fill-surface stroke-chart-covers"
                    : "fill-surface stroke-chart-line"
              }
              strokeWidth={2}
            />
          ) : null,
        )}
        {c && callout ? (
          <g aria-hidden>
            <rect x={boxX} y={boxY} width={boxW} height={20} rx={6} className="fill-primary" />
            <text
              x={boxX + boxW / 2}
              y={boxY + 14}
              textAnchor="middle"
              className="fill-primary-foreground text-[10px] font-bold"
            >
              {callout.text}
            </text>
          </g>
        ) : null}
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
