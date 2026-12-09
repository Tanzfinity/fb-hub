"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "@/components/ui/link";
import { Alert } from "@/components/ui/feedback";
import { cn } from "@/lib/utils";
import { loadCalendarMonth } from "./actions";
import { shiftMonth } from "./format";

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

/** One month of the calendar as the server built it (all strings already translated). */
export type CalendarMonthView = {
  /** YYYY-MM. */
  month: string;
  /** "December 2026". */
  title: string;
  cells: CalendarCellView[][];
  days: Record<string, CalendarDayView>;
  initialDay: string;
  showEvents: boolean;
  showLeave: boolean;
  /** Events or leave could not be read for this month. */
  failed: boolean;
};

const plainClick = (e: React.MouseEvent) =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/**
 * The calendar's month switcher, grid and day list. Previous and next are links to
 * `?month=` (they work without JavaScript); with JavaScript they load just that month
 * through a server action instead of re-rendering the whole overview.
 */
export function CalendarMonth({
  initial,
  orgSlug,
  query,
  weekdays,
  labels,
}: {
  initial: CalendarMonthView;
  orgSlug: string;
  /** Other query parameters to keep on the month links. */
  query: Record<string, string>;
  weekdays: { short: string; long: string }[];
  labels: { previous: string; next: string; loading: string; loadFailed: string };
}) {
  const [state, setState] = React.useState({ from: initial, view: initial, error: false });
  const [pending, setPending] = React.useState(false);
  // A fresh server render (a refresh) starts again from its month ...
  if (state.from !== initial) {
    setState({ from: initial, view: initial, error: false });
    setPending(false);
  }
  const latest = React.useRef(0);
  // ... and any month request from before it is ignored when it lands.
  React.useEffect(() => {
    latest.current += 1;
  }, [initial]);
  const { view, error } = state;

  const href = (m: string) => {
    const q = new URLSearchParams({ ...query, month: m });
    return `/app/${orgSlug}?${q.toString()}`;
  };
  const go = (m: string) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!plainClick(e)) return;
    e.preventDefault();
    const id = ++latest.current;
    const current = () => id === latest.current;
    setPending(true);
    loadCalendarMonth({ orgSlug, month: m })
      .then((r) => {
        if (!current()) return;
        if (r.status === "ok") {
          setState((s) => ({ ...s, view: r.view, error: false }));
          // Keep the month on reload and in shared links, without a server round trip.
          window.history.replaceState(null, "", href(m));
        } else setState((s) => ({ ...s, error: true }));
      })
      .catch(() => {
        if (current()) setState((s) => ({ ...s, error: true }));
      })
      .finally(() => {
        if (current()) setPending(false);
      });
  };
  const prev = shiftMonth(view.month, -1);
  const next = shiftMonth(view.month, 1);
  const navClass =
    "text-muted-foreground hover:bg-surface-muted flex size-11 items-center justify-center rounded-md";

  return (
    <>
      {view.failed || error ? <Alert tone="warning">{labels.loadFailed}</Alert> : null}
      <div className="flex items-center justify-between md:w-[calc((100%-1.25rem)*1.35/2.35)]">
        <Link
          href={href(prev)}
          aria-label={labels.previous}
          onClick={go(prev)}
          className={navClass}
        >
          <ChevronLeft className="size-4" aria-hidden />
        </Link>
        <h3 className="text-sm font-bold">{view.title}</h3>
        <Link href={href(next)} aria-label={labels.next} onClick={go(next)} className={navClass}>
          <ChevronRight className="size-4" aria-hidden />
        </Link>
      </div>
      <p role="status" className="sr-only">
        {pending ? labels.loading : ""}
      </p>
      <div aria-busy={pending} className={cn("transition-opacity", pending && "opacity-60")}>
        <CalendarView
          key={view.month}
          weeks={view.cells}
          days={view.days}
          initialDay={view.initialDay}
          weekdays={weekdays}
          gridLabel={view.title}
        />
      </div>
    </>
  );
}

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
      <div role="group" aria-label={gridLabel} className="-mx-2 min-w-0 sm:mx-0">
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
                        className="bg-primary text-primary-foreground flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 text-xs font-bold"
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
