"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export type CalendarCellView = {
  day: string;
  dayNumber: number;
  inMonth: boolean;
  isToday: boolean;
  count: number;
  /** "{date}, {n} items". */
  ariaLabel: string;
};

export type CalendarDayView = {
  heading: string;
  countText: string;
  items: { id: string; kind: "event" | "leave"; initials: string; title: string; line: string }[];
};

/**
 * The month grid and the chosen day's list. Only switches the chosen day: every item for
 * the month comes from the server.
 */
export function CalendarView({
  weeks,
  days,
  initialDay,
  weekdays,
  gridLabel,
}: {
  weeks: CalendarCellView[][];
  days: Record<string, CalendarDayView>;
  initialDay: string;
  weekdays: { short: string; long: string }[];
  gridLabel: string;
}) {
  const [chosen, setChosen] = React.useState(initialDay);
  const detail = days[chosen];
  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <div role="group" aria-label={gridLabel} className="min-w-0">
        <div className="grid grid-cols-7 text-center" aria-hidden>
          {weekdays.map((w) => (
            <span key={w.short} className="text-muted-foreground py-2 text-[11px] font-bold">
              {w.short}
            </span>
          ))}
        </div>
        <div className="flex flex-col">
          {weeks.map((week) => (
            <div key={week[0].day} className="border-border grid grid-cols-7 border-t">
              {week.map((c) =>
                c.inMonth ? (
                  <button
                    key={c.day}
                    type="button"
                    aria-pressed={c.day === chosen}
                    aria-label={c.ariaLabel}
                    onClick={() => setChosen(c.day)}
                    className={cn(
                      "relative my-0.5 flex min-h-12 flex-col items-center gap-1 rounded-md pt-1.5 text-[13px]",
                      c.day === chosen
                        ? "bg-accent text-accent-foreground font-bold"
                        : "text-foreground hover:bg-surface-muted",
                      c.isToday && c.day !== chosen && "ring-accent font-bold ring-2 ring-inset",
                    )}
                  >
                    <span aria-hidden>{c.dayNumber}</span>
                    {c.count > 0 ? (
                      <span
                        aria-hidden
                        className="bg-primary text-primary-foreground flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold"
                      >
                        {c.count}
                      </span>
                    ) : null}
                  </button>
                ) : (
                  <span
                    key={c.day}
                    aria-hidden
                    className="text-muted-foreground flex min-h-12 justify-center pt-2 text-[13px] font-light"
                  >
                    {c.dayNumber}
                  </span>
                ),
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="bg-table-head min-w-0 rounded-lg p-3.5" aria-live="polite">
        {detail ? (
          <>
            <h3 className="text-center text-[13px] font-bold">{detail.heading}</h3>
            <p className="text-muted-foreground mb-2 text-center text-xs">{detail.countText}</p>
            <ul className="flex flex-col gap-2">
              {detail.items.map((i) => (
                <li
                  key={`${i.kind}-${i.id}`}
                  className="border-border bg-surface flex items-start gap-2.5 rounded-md border px-3 py-2.5"
                >
                  <span
                    aria-hidden
                    className={cn(
                      "flex size-[30px] shrink-0 items-center justify-center rounded-full text-[11px] font-bold",
                      i.kind === "event"
                        ? "bg-primary text-primary-foreground"
                        : "bg-tint text-tint-foreground",
                    )}
                  >
                    {i.initials}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-bold">{i.title}</span>
                    <span className="text-muted-foreground block text-xs">{i.line}</span>
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </div>
  );
}
