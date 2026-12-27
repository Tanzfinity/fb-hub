import { bar3d } from "@/components/charts/bar3d";
import { ChartTable } from "@/components/charts/chart-table";
import { cn } from "@/lib/utils";
import { trendScale } from "../../dash-words";

export type TrendBar = {
  key: string;
  /** "D" under the bar, "December 2026" in the table. */
  short: string;
  name: string;
  now: number | null;
  plan: number | null;
  /** What the bar says when it is pointed at, for a mouse; the table says it to everybody else. */
  words: string;
  nowWords: string;
  planWords: string;
  /** Not over: drawn as an outline. */
  expected: boolean;
};

/** Thirteen months of one amount as bars, with the budget as a line across each. Losses go under £0. */
export function TrendChart({
  bars,
  format,
  labels,
}: {
  bars: TrendBar[];
  format: (pence: number) => string;
  labels: {
    toggle: string;
    caption: string;
    month: string;
    actual: string;
    expected: string;
    budget: string;
    /** When a month that is over has no bar. */
    gap: string;
  };
}) {
  const { min, max, ticks } = trendScale(bars.flatMap((b) => [b.now ?? 0, b.plan ?? 0]));
  const at = (n: number) => ((n - min) / (max - min)) * 100;
  const zero = at(0);
  const open = bars.some((b) => b.expected);
  return (
    <div className="px-5 py-4">
      <div className="relative h-56 pt-2 pl-12">
        <div aria-hidden className="absolute inset-0 top-2 bottom-6 left-0">
          {ticks.map((n) => (
            <div
              key={n}
              className="absolute right-0 left-0 flex translate-y-1/2 items-center"
              style={{ bottom: `${at(n)}%` }}
            >
              <span className="text-muted-foreground w-12 shrink-0 text-xs tabular-nums">
                {format(n)}
              </span>
              <span className={cn("flex-1 border-t", n === 0 ? "border-input" : "border-border")} />
            </div>
          ))}
        </div>
        <ul aria-hidden className="relative flex h-full">
          {bars.map((b, i) => (
            <li key={b.key} className="min-w-0 flex-1">
              <div className="group hover:bg-surface-muted relative flex h-full flex-col rounded-[6px]">
                <span className="relative min-h-0 flex-1">
                  {b.now === null ? null : (
                    <span
                      data-bar={b.now}
                      data-bar3d={b.expected ? undefined : bar3d(b.now)}
                      className={cn(
                        "absolute left-1/2 w-3/5 max-w-9 -translate-x-1/2",
                        b.now < 0 ? "rounded-b-[4px]" : "rounded-t-[4px]",
                        b.expected
                          ? "border-accent-text bg-surface border-2 border-dashed"
                          : "bg-chart-line",
                      )}
                      style={{
                        bottom: `${Math.min(zero, at(b.now))}%`,
                        height: `max(2px, ${Math.abs(at(b.now) - zero)}%)`,
                      }}
                    />
                  )}
                  {b.plan === null ? null : (
                    <span
                      className="bg-chart-highlight ring-surface absolute left-1/2 h-[3px] w-4/5 max-w-12 -translate-x-1/2 translate-y-1/2 ring-2"
                      style={{ bottom: `${at(b.plan)}%` }}
                    />
                  )}
                </span>
                <span
                  className={cn(
                    "text-muted-foreground h-6 pt-1 text-center text-xs",
                    i === bars.length - 1 && "text-foreground font-bold",
                  )}
                >
                  {b.short}
                </span>
                <span
                  aria-hidden
                  className={cn(
                    "bg-foreground text-background pointer-events-none absolute bottom-full z-10 hidden w-max max-w-48 rounded-[8px] px-3 py-2 text-left text-xs group-hover:block",
                    i < 4 ? "left-0" : i > 8 ? "right-0" : "left-1/2 -translate-x-1/2",
                  )}
                >
                  {b.words}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <li className="flex items-center gap-2">
          <span aria-hidden className="bg-chart-line size-3 rounded-[3px]" />
          {labels.actual}
        </li>
        {open ? (
          <li className="flex items-center gap-2">
            <span
              aria-hidden
              className="border-accent-text size-3 rounded-[3px] border-2 border-dashed"
            />
            {labels.expected}
          </li>
        ) : null}
        <li className="flex items-center gap-2">
          <span aria-hidden className="bg-chart-highlight h-[3px] w-4" />
          {labels.budget}
        </li>
      </ul>
      {bars.some((b) => b.now === null && b.plan !== null) ? (
        <p className="text-muted-foreground mt-2 text-sm">{labels.gap}</p>
      ) : null}
      <ChartTable
        toggle={labels.toggle}
        caption={labels.caption}
        columns={[
          labels.month,
          open ? `${labels.actual} / ${labels.expected}` : labels.actual,
          labels.budget,
        ]}
        rows={bars.map((b) => [b.name, b.nowWords, b.planWords])}
      />
    </div>
  );
}
