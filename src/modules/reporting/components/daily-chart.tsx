import { formatDate } from "@/core/time";
import { percent } from "../report";

type Day = { date: string; due: number; completed: number };

/**
 * Checklist completion per day: one series (percentage of due checklists done),
 * so no legend; the card title names it. Each bar has a hover/focus tooltip and
 * the same figures are available as a table.
 */
export function DailyChart({
  days,
  labels,
}: {
  days: Day[];
  labels: {
    chartLabel: string;
    tooltip: (d: { date: string; completed: number; due: number; pct: number | null }) => string;
    noneDue: string;
    tableToggle: string;
    date: string;
    due: string;
    done: string;
    rate: string;
  };
}) {
  const many = days.length > 31;
  return (
    <div className="flex flex-col gap-3">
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
          aria-label={labels.chartLabel}
        >
          {days.map((d) => {
            const pct = percent(d.completed, d.due);
            const text = labels.tooltip({ ...d, date: formatDate(d.date), pct });
            return (
              <li key={d.date} className="group relative flex h-full min-w-0 flex-1 items-end">
                <span
                  role="img"
                  tabIndex={0}
                  aria-label={d.due === 0 ? `${formatDate(d.date)}: ${labels.noneDue}` : text}
                  className="focus-visible:outline-ring flex h-full w-full items-end rounded-t-[4px] outline-offset-2 focus-visible:outline-2"
                >
                  {d.due === 0 ? (
                    <span className="bg-border block h-[2px] w-full" />
                  ) : (
                    <span
                      className="bg-accent block w-full rounded-t-[4px]"
                      style={{ height: `${Math.max(pct ?? 0, 2)}%` }}
                    />
                  )}
                </span>
                <span
                  role="tooltip"
                  className="bg-foreground text-background pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 rounded-md px-2 py-1 text-xs whitespace-nowrap shadow-md group-focus-within:block group-hover:block"
                >
                  {d.due === 0 ? `${formatDate(d.date)} · ${labels.noneDue}` : text}
                </span>
              </li>
            );
          })}
        </ul>
        <div className="text-muted-foreground mt-1 ml-8 flex justify-between text-xs" aria-hidden>
          <span>{days[0] ? formatDate(days[0].date) : ""}</span>
          <span>{days.length ? formatDate(days[days.length - 1].date) : ""}</span>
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
                <th className="py-1 font-medium">{labels.date}</th>
                <th className="py-1 text-right font-medium">{labels.due}</th>
                <th className="py-1 text-right font-medium">{labels.done}</th>
                <th className="py-1 text-right font-medium">{labels.rate}</th>
              </tr>
            </thead>
            <tbody>
              {days.map((d) => {
                const pct = percent(d.completed, d.due);
                return (
                  <tr key={d.date} className="border-border border-t">
                    <td className="py-1">{formatDate(d.date)}</td>
                    <td className="py-1 text-right tabular-nums">{d.due}</td>
                    <td className="py-1 text-right tabular-nums">{d.completed}</td>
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
