"use client";

import * as React from "react";
import { Alert, Skeleton } from "@/components/ui/feedback";
import { Gauge } from "@/components/charts/gauge";
import { cn } from "@/lib/utils";
import { loadFoodSafetyFigures, type FoodSafetyFigures as Figures } from "./actions";
import { foodSafetyPct, type Ratio } from "./shape";

/** Below this a bar uses the warning colour (its % is always written as text too). */
const WARN_BELOW = 80;

export type FoodSafetyRowView = { key: string; label: string; ratio: Ratio };

export type FoodSafetyLabels = {
  temperatures: string;
  cleaning: string;
  gaugeLabel: string;
  doneOnTime: string;
  noData: string;
  nothingDue: string;
  loading: string;
  loadFailed: string;
};

/**
 * The food safety score and its parts. The card sits below the fold, so its 7-day figures
 * load through a server action once it comes near the screen, not with the page. The
 * checks rows and totals come from the page, which already read them for the checks chart.
 */
export function FoodSafetyFigures({
  orgSlug,
  checks,
  checkRows,
  checksFailed,
  labels,
}: {
  orgSlug: string;
  /** Checks on time over the 7 days, when known (part of the score). */
  checks: { due: number; onTime: number } | null;
  checkRows: FoodSafetyRowView[];
  checksFailed: boolean;
  labels: FoodSafetyLabels;
}) {
  const box = React.useRef<HTMLDivElement>(null);
  const [figures, setFigures] = React.useState<Figures | null>(null);
  const [error, setError] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    let started = false;
    const load = () => {
      if (started) return;
      started = true;
      loadFoodSafetyFigures({ orgSlug })
        .then((r) => {
          if (!live) return;
          if (r.status === "ok") setFigures(r.figures);
          else setError(true);
        })
        .catch(() => {
          if (live) setError(true);
        });
    };
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      load();
      return () => {
        live = false;
      };
    }
    const seen = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          seen.disconnect();
          load();
        }
      },
      { rootMargin: "300px 0px" },
    );
    seen.observe(el);
    return () => {
      live = false;
      seen.disconnect();
    };
  }, [orgSlug]);

  const loading = !figures && !error;
  const parts = figures?.parts ?? null;
  const rows: FoodSafetyRowView[] = parts
    ? [
        { key: "temperatures", label: labels.temperatures, ratio: parts.temperatures },
        { key: "cleaning", label: labels.cleaning, ratio: parts.cleaning },
        ...checkRows,
      ]
    : checkRows;
  const failed = error || checksFailed || !!figures?.failed;
  const lines = [figures?.deliveries, figures?.dishes].filter((l): l is string => !!l);

  return (
    <div ref={box} aria-busy={loading} className="flex flex-col gap-4">
      <p role="status" className="sr-only">
        {loading ? labels.loading : ""}
      </p>
      {loading ? (
        <>
          <Skeleton className="mx-auto h-[130px] w-full max-w-[240px] rounded-lg" />
          <Skeleton className="h-24 w-full rounded-lg" />
        </>
      ) : (
        <>
          {parts ? (
            <Gauge
              value={foodSafetyPct(parts, checks)}
              label={labels.gaugeLabel}
              noDataLabel={labels.noData}
              caption={labels.doneOnTime}
              size={240}
              shape="semi"
              className="mx-auto w-full max-w-[240px]"
            />
          ) : null}
          {rows.length ? (
            <dl className="grid grid-cols-1 gap-x-5 gap-y-3.5 min-[420px]:grid-cols-2">
              {rows.map((r) => (
                <div
                  key={r.key}
                  className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1.5 text-xs"
                >
                  <dt className="text-muted-foreground">{r.label}</dt>
                  <dd
                    className={cn(
                      "font-bold tabular-nums",
                      r.ratio.pct === null
                        ? "text-muted-foreground font-medium"
                        : r.ratio.pct < WARN_BELOW
                          ? "text-warning"
                          : "text-accent-text",
                    )}
                  >
                    {r.ratio.pct === null ? labels.nothingDue : `${r.ratio.pct}%`}
                  </dd>
                  <dd
                    className="bg-surface-muted col-span-2 h-1.5 overflow-hidden rounded-full"
                    aria-hidden
                  >
                    <div
                      className={cn(
                        "h-full rounded-full",
                        r.ratio.pct !== null && r.ratio.pct < WARN_BELOW
                          ? "bg-warning"
                          : "bg-accent",
                      )}
                      style={{ width: `${r.ratio.pct ?? 0}%` }}
                    />
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
          {lines.length ? (
            <ul className="text-muted-foreground flex flex-col gap-1 text-xs">
              {lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          ) : null}
        </>
      )}
      {failed ? <Alert tone="warning">{labels.loadFailed}</Alert> : null}
    </div>
  );
}
