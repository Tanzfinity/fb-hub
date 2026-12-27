import { bar3d } from "@/components/charts/bar3d";
import { ChartTable } from "@/components/charts/chart-table";
import { cn } from "@/lib/utils";
import type { CashWeek } from "../cash-flow";
import { shortPounds, trendScale } from "../dash-words";

/** Thirteen amounts stand side by side, so a large one goes without its last hundreds: "£443k". */
const inShort = (pence: number) =>
  shortPounds(Math.abs(pence) < 10_000_000 ? pence : Math.round(pence / 100_000) * 100_000);

/**
 * The balance at the end of each week: the business's own money, and on top of it what belongs to guests. The minimum
 * is a line across, to be read against the business's own part.
 */
export function CashChart({
  weeks,
  lowest,
  minimum,
  short,
  day,
  format,
  labels,
}: {
  weeks: CashWeek[];
  /** The Monday of the lowest week. */
  lowest: string;
  minimum: number | null;
  /** "28/12" under a bar. */
  short: (day: string) => string;
  /** "28/12/2026" in the table. */
  day: (day: string) => string;
  format: (pence: number) => string;
  labels: {
    yours: string;
    guests: string;
    minimum: string;
    low: string;
    toggle: string;
    caption: string;
    week: string;
    total: string;
    /** What a bar says to a mouse; the table says it to everybody else. */
    words: (w: CashWeek) => string;
  };
}) {
  const { min, max, ticks } = trendScale([...weeks.map((w) => w.close), minimum ?? 0]);
  const at = (n: number) => ((n - min) / (max - min)) * 100;
  const zero = at(0);
  const guests = weeks.some((w) => w.held > 0);
  return (
    <div className="px-5 py-4">
      <div className="relative h-64 pt-6 pl-13">
        <div aria-hidden className="absolute inset-0 top-6 bottom-6 left-0">
          {ticks.map((n) => (
            <div
              key={n}
              className="absolute right-0 left-0 flex translate-y-1/2 items-center"
              style={{ bottom: `${at(n)}%` }}
            >
              <span className="text-muted-foreground w-13 shrink-0 text-xs whitespace-nowrap tabular-nums">
                {shortPounds(n)}
              </span>
              <span className={cn("flex-1 border-t", n === 0 ? "border-input" : "border-border")} />
            </div>
          ))}
        </div>
        <ul aria-hidden className="relative flex h-full">
          {weeks.map((w, i) => {
            const low = w.start === lowest;
            const held = Math.min(w.held, Math.max(0, w.close));
            const own = w.close - held;
            return (
              <li key={w.start} className="min-w-0 flex-1">
                <div className="group hover:bg-surface-muted relative flex h-full flex-col rounded-[6px]">
                  <span className="relative min-h-0 flex-1">
                    <span
                      data-bar={w.close}
                      data-bar3d={bar3d(own)}
                      className={cn(
                        "absolute left-1/2 w-3/5 max-w-10 -translate-x-1/2",
                        own < 0 ? "rounded-b-[4px]" : held === 0 && "rounded-t-[4px]",
                        low ? "bg-chart-highlight" : "bg-chart-line",
                      )}
                      style={{
                        bottom: `${Math.min(zero, at(own))}%`,
                        height: `max(2px, ${Math.abs(at(own) - zero)}%)`,
                      }}
                    />
                    {held > 0 ? (
                      <span
                        className="border-chart-highlight bg-surface absolute left-1/2 w-3/5 max-w-10 -translate-x-1/2 rounded-t-[4px] border border-b-2 border-b-(--surface) bg-[repeating-linear-gradient(135deg,var(--chart-highlight)_0_1.5px,transparent_1.5px_5px)]"
                        style={{
                          bottom: `${at(own)}%`,
                          height: `max(4px, ${at(w.close) - at(own)}%)`,
                        }}
                      />
                    ) : null}
                    <span
                      className={cn(
                        "bg-surface absolute left-1/2 z-2 -translate-x-1/2 rounded-[3px] px-0.5 text-xs leading-4 whitespace-nowrap tabular-nums",
                        w.close < 0 ? "mt-1" : "mb-1",
                        // On a phone the bars are narrower than their amounts: the first, the lowest and the last.
                        low ? "font-bold" : i !== 0 && i !== weeks.length - 1 && "max-lg:hidden",
                        !low &&
                          Math.abs(i - weeks.findIndex((x) => x.start === lowest)) < 3 &&
                          "max-lg:hidden",
                      )}
                      style={
                        w.close < 0
                          ? { top: `${100 - at(w.close)}%` }
                          : { bottom: `${at(w.close)}%` }
                      }
                    >
                      {inShort(w.close)}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "text-muted-foreground h-6 pt-1 text-center text-xs whitespace-nowrap tabular-nums",
                      low && "text-foreground font-bold",
                      !low && i % 4 !== 0 && "max-lg:invisible",
                      !low &&
                        Math.abs(i - weeks.findIndex((x) => x.start === lowest)) < 2 &&
                        "max-lg:invisible",
                    )}
                  >
                    <span className="inline-block max-lg:-mx-4">{short(w.start)}</span>
                  </span>
                  <span
                    className={cn(
                      "bg-foreground text-background pointer-events-none absolute bottom-full z-10 hidden w-max max-w-52 rounded-[8px] px-3 py-2 text-left text-xs group-hover:block",
                      i < 4 ? "left-0" : i > 8 ? "right-0" : "left-1/2 -translate-x-1/2",
                    )}
                  >
                    {labels.words(w)}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
        {minimum === null ? null : (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 top-6 bottom-6 left-13 z-1"
          >
            <span
              className="absolute right-0 left-0 border-t-2 border-dashed border-(--danger-text)"
              style={{ bottom: `${at(minimum)}%` }}
            />
          </div>
        )}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <li className="flex items-center gap-2">
          <span aria-hidden className="bg-chart-line size-3 rounded-[3px]" />
          {labels.yours}
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="bg-chart-highlight size-3 rounded-[3px]" />
          {labels.low}
        </li>
        {guests ? (
          <li className="flex items-center gap-2">
            <span
              aria-hidden
              className="border-chart-highlight size-3 rounded-[3px] border bg-[repeating-linear-gradient(135deg,var(--chart-highlight)_0_1.5px,transparent_1.5px_4px)]"
            />
            {labels.guests}
          </li>
        ) : null}
        {minimum === null ? null : (
          <li className="flex items-center gap-2">
            <span aria-hidden className="w-5 border-t-2 border-dashed border-(--danger-text)" />
            {labels.minimum}
          </li>
        )}
      </ul>
      <ChartTable
        toggle={labels.toggle}
        caption={labels.caption}
        columns={[labels.week, labels.total, labels.yours, labels.guests]}
        rows={weeks.map((w) => [
          day(w.start),
          format(w.close),
          format(w.close - w.held),
          format(w.held),
        ])}
      />
    </div>
  );
}
