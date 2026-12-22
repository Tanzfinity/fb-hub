import { Check, ClipboardCheck, UsersRound, UtensilsCrossed } from "lucide-react";
import Link from "@/components/ui/link";
import { GlassPanel } from "@/components/ui/glass-panel";
import { ProgressTrack } from "@/components/ui/progress-track";
import { SeeMoreLink } from "@/components/ui/see-more-link";

/** Rows in the panel (board APP1); the rest are counted in "See more". */
export const COMING_UP_ROWS = 3;

export type ComingUpRow = {
  key: string;
  time: string;
  title: string;
  area: "operations" | "fnb" | "people";
  areaLabel: string;
  href: string;
  done: boolean;
};

export type ComingUpLabels = {
  kicker: string;
  title: string;
  label: string;
  checksDone: string;
  /** "{done} of {total}". */
  checksOf: string;
  empty: string;
  done: string;
};

const ICON = { operations: ClipboardCheck, fnb: UtensilsCrossed, people: UsersRound } as const;

/**
 * "Coming up today" (board APP1): the Overview hero's clear-glass panel. The next timed items
 * from Today's Plan (the same request-cached data), each with its time in a gradient pill and its
 * area; then checks done and "See more (n)" to Today.
 */
export function ComingUpList({
  rows,
  checks,
  seeMoreHref,
  labels,
}: {
  rows: ComingUpRow[];
  checks: { done: number; total: number };
  seeMoreHref: string;
  labels: ComingUpLabels;
}) {
  const shown = rows.slice(0, COMING_UP_ROWS);
  const of = labels.checksOf
    .replace("{done}", String(checks.done))
    .replace("{total}", String(checks.total));
  const footer =
    checks.total > 0 || rows.length > COMING_UP_ROWS ? (
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        {checks.total > 0 ? (
          <div className="min-w-40 flex-1">
            <div className="text-muted-foreground mb-1.5 flex justify-between gap-3 text-sm">
              <span>{labels.checksDone}</span>
              <span className="text-foreground font-bold tabular-nums">{of}</span>
            </div>
            <ProgressTrack value={checks.done} max={checks.total} label={labels.checksDone} />
          </div>
        ) : null}
        <SeeMoreLink href={seeMoreHref} total={rows.length} shown={shown.length} />
      </div>
    ) : undefined;

  return (
    <GlassPanel
      dense
      kicker={labels.kicker}
      title={labels.title}
      count={rows.length}
      footer={footer}
    >
      {shown.length === 0 ? (
        <p className="text-muted-foreground py-2 text-sm">{labels.empty}</p>
      ) : (
        <ol aria-label={labels.label} className="flex flex-col gap-0.5">
          {shown.map((r, i) => {
            const Icon = ICON[r.area];
            return (
              <li key={r.key} className="relative">
                {i < shown.length - 1 ? (
                  <span
                    aria-hidden
                    className="bg-border absolute top-10 bottom-[-4px] left-[29px] w-px"
                  />
                ) : null}
                <Link
                  href={r.href}
                  className="hover:bg-surface/50 -mx-2 flex min-h-11 items-center gap-3 rounded-xl px-2 py-1"
                >
                  <span className="w-[58px] shrink-0 rounded-full bg-(image:--band) py-1.5 text-center text-sm font-bold text-white tabular-nums">
                    {r.time}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold break-words">{r.title}</span>
                    <span className="text-muted-foreground flex items-center gap-1 text-xs">
                      <Icon aria-hidden className="size-3.5" />
                      {r.areaLabel}
                    </span>
                  </span>
                  {r.done ? (
                    <span
                      role="img"
                      aria-label={labels.done}
                      className="bg-success-tint text-success inline-flex size-7 shrink-0 items-center justify-center rounded-full"
                    >
                      <Check aria-hidden className="size-4" strokeWidth={3} />
                    </span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </GlassPanel>
  );
}
