import { bar3d } from "@/components/charts/bar3d";
import { formatDate } from "@/core/time";
import { bucketDays, percent, type Bucket, type Granularity } from "../report";

type Day = { date: string; due: number; completed: number };

const MONTH = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * Checklist completion over time: one series (percentage of due checklists done),
 * so no legend; the card title names it. Long periods are grouped into weeks or
 * months. Each bar has a hover/focus tooltip and the figures are also a table.
 */
export function DailyChart({
  days,
  labels,
}: {
  days: Day[];
  labels: {
    chartLabel: (granularity: Granularity) => string;
    period: (granularity: Granularity, start: string, end: string) => string;
    tooltip: (d: { period: string; completed: number; due: number; pct: number | null }) => string;
    noneDue: string;
    tableToggle: string;
    date: (granularity: Granularity) => string;
    due: string;
    done: string;
    rate: string;
  };
}) {
  const { granularity, buckets } = bucketDays(days);
  const name = (b: Bucket) =>
    granularity === "day"
      ? formatDate(b.start)
      : granularity === "month"
        ? labels.period("month", MONTH.format(new Date(`${b.start}T12:00:00Z`)), "")
        : labels.period("week", formatDate(b.start), formatDate(b.end));
  const many = buckets.length > 31;

  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold">{labels.chartLabel(granularity)}</h3>
      <div className="relative">
        {/* Recessive guides at 0, 50 and 100% */}
        <div
          className="pointer-events-none absolute inset-0 flex flex-col justify-between"
          aria-hidden
        >
          {[100, 50, 0].map((g) => (
            <div key={g} className="border-border flex items-start border-t">
              <span className="text-muted-foreground bg-surface -mt-2.5 pr-1 text-[10px]">
                {g}%
              </span>
            </div>
          ))}
        </div>
        <ul
          className={`relative ml-8 flex h-40 items-end ${many ? "gap-[2px]" : "gap-1"}`}
          aria-label={labels.chartLabel(granularity)}
        >
          {buckets.map((b) => {
            const pct = percent(b.completed, b.due);
            const text =
              b.due === 0
                ? `${name(b)}: ${labels.noneDue}`
                : labels.tooltip({ period: name(b), completed: b.completed, due: b.due, pct });
            return (
              <li key={b.start} className="group relative flex h-full min-w-0 flex-1 items-end">
                <span
                  role="img"
                  tabIndex={0}
                  aria-label={text}
                  className="focus-visible:outline-ring flex h-full w-full items-end rounded-t-[4px] outline-offset-2 focus-visible:outline-2"
                >
                  {b.due === 0 ? (
                    <span className="bg-border block h-[2px] w-full" />
                  ) : (
                    <span
                      data-bar3d={bar3d(pct)}
                      className="bg-primary relative block w-full rounded-t-[4px]"
                      style={{ height: `${Math.max(pct ?? 0, 2)}%` }}
                    />
                  )}
                </span>
                <span
                  role="tooltip"
                  className="bg-foreground text-background pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 rounded-md px-2 py-1 text-xs whitespace-nowrap shadow-md group-focus-within:block group-hover:block"
                >
                  {text}
                </span>
              </li>
            );
          })}
        </ul>
        <div className="text-muted-foreground mt-1 ml-8 flex justify-between text-xs" aria-hidden>
          <span>{buckets[0] ? formatDate(buckets[0].start) : ""}</span>
          <span>{buckets.length ? formatDate(buckets[buckets.length - 1].end) : ""}</span>
        </div>
      </div>
      <details>
        <summary className="text-primary cursor-pointer text-sm font-semibold">
          {labels.tableToggle}
        </summary>
        <div className="mt-2 max-h-72 overflow-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-muted-foreground text-left">
                <th className="py-1 font-medium">{labels.date(granularity)}</th>
                <th className="py-1 text-right font-medium">{labels.due}</th>
                <th className="py-1 text-right font-medium">{labels.done}</th>
                <th className="py-1 text-right font-medium">{labels.rate}</th>
              </tr>
            </thead>
            <tbody>
              {buckets.map((b) => {
                const pct = percent(b.completed, b.due);
                return (
                  <tr key={b.start} className="border-border border-t">
                    <td className="py-1">{name(b)}</td>
                    <td className="py-1 text-right tabular-nums">{b.due}</td>
                    <td className="py-1 text-right tabular-nums">{b.completed}</td>
                    <td className="py-1 text-right tabular-nums">
                      {pct === null ? "—" : `${pct}%`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
