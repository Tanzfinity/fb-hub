"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Calendar or list, for the spa's "Today's diary" panel. Both come ready from the server; this
 * only chooses which one shows (the other is hidden from everyone, screen readers included).
 */
export function DiaryViewSwitch({
  label,
  calendarLabel,
  listLabel,
  calendar,
  list,
}: {
  label: string;
  calendarLabel: string;
  listLabel: string;
  calendar: ReactNode;
  list: ReactNode;
}) {
  const [view, setView] = useState<"calendar" | "list">("calendar");
  const calendarRef = useRef<HTMLDivElement>(null);
  // The whole-day calendar opens an hour before now, inside its own box: the page does not move.
  useEffect(() => {
    const boxes = calendarRef.current?.querySelectorAll<HTMLElement>("[data-now-top]") ?? [];
    for (const box of boxes) {
      const hour = Number(box.dataset.hourHeight);
      box.scrollTop = Math.max(0, Number(box.dataset.nowTop) - hour);
    }
  }, []);
  const button = (key: "calendar" | "list", text: string) => (
    <button
      type="button"
      aria-pressed={view === key}
      onClick={() => setView(key)}
      className={cn(
        "min-h-11 rounded-full px-4 text-sm font-semibold",
        view === key
          ? "bg-ink text-ink-foreground"
          : "text-muted-foreground hover:bg-surface-muted hover:text-foreground",
      )}
    >
      {text}
    </button>
  );
  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label={label} className="flex gap-1">
        {button("calendar", calendarLabel)}
        {button("list", listLabel)}
      </div>
      <div ref={calendarRef} hidden={view !== "calendar"}>
        {calendar}
      </div>
      <div hidden={view !== "list"}>{list}</div>
    </div>
  );
}
