import * as React from "react";
import Link from "@/components/ui/link";
import { useTranslations } from "next-intl";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/feedback";
import { IconCircle } from "@/components/ui/icon-circle";

type BadgeTone = NonNullable<React.ComponentProps<typeof Badge>["tone"]>;

/**
 * One headline figure with an icon, for use inside a `StatTileRow` in a single Card.
 * `period` names the window the figure covers (Now, Today, Last 7 days…). The `hero` variant
 * (the figure that matters most) is drawn like the others since Option A (owner, 12/12/2026):
 * a dark figure on white, a grey icon; colour is kept for problems.
 *
 * Missing figures are never invented: `unavailable` (or a `null`/`undefined` value) shows a word
 * instead of the figure ("Not connected", "Unavailable" or "No data") and hides the pill. A real
 * `0` is still shown as 0. `unavailableHref` adds a "Set up" link; pass it only to people who
 * can manage integrations.
 */
export function StatTile({
  icon,
  tone = "neutral",
  label,
  qualifier,
  value,
  pill,
  footnote,
  period,
  unavailable,
  unavailableHref,
  className,
}: {
  icon: LucideIcon;
  tone?: React.ComponentProps<typeof IconCircle>["tone"];
  label: string;
  qualifier?: string;
  value: React.ReactNode | null;
  pill?: { text: string; tone: BadgeTone };
  footnote?: React.ReactNode;
  period?: string;
  /** Kept for callers; since Option A the hero tile is drawn like the others. */
  variant?: "plain" | "hero";
  /** Why the figure is missing: the source is not set up, cannot be reached, or has no records. */
  unavailable?: "notConnected" | "unavailable" | "noData";
  /** Where to set the source up; shown only when the figure is missing. */
  unavailableHref?: string;
  className?: string;
}) {
  const t = useTranslations("common");
  const missing = unavailable ?? (value === null || value === undefined ? "noData" : undefined);
  return (
    <div className={cn("flex items-start gap-3 p-4 sm:p-5", className)}>
      <IconCircle icon={icon} tone={tone} size="md" />
      <div className="min-w-0">
        <p className="text-muted-foreground text-[13px] font-medium">
          {label}
          {qualifier ? <span className="ml-1 font-normal">{qualifier}</span> : null}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-2">
          <span
            data-slot="stat-value"
            className={cn(
              missing
                ? "text-[17px] leading-tight font-semibold"
                : "text-[28px] leading-tight font-bold tracking-tight tabular-nums",
              missing ? "text-muted-foreground" : "text-foreground",
            )}
          >
            {missing ? t(missing) : value}
          </span>
          {pill && !missing ? <Badge tone={pill.tone}>{pill.text}</Badge> : null}
        </p>
        {missing && unavailableHref ? (
          <Link
            href={unavailableHref}
            className="focus-visible:ring-ring text-accent-text inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-2 focus-visible:ring-2 focus-visible:outline-none"
          >
            {t("setUp")}
          </Link>
        ) : null}
        {footnote || period ? (
          <p className="text-muted-foreground mt-0.5 text-xs">
            {period ? <span className="font-semibold">{period}</span> : null}
            {period && footnote ? " · " : null}
            {footnote}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Lays tiles side by side with dividers between them (stacked below 640 px). It intentionally
 * never wraps, so the dividers stay correct: use two rows for more than four tiles.
 */
export function StatTileRow({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "divide-border grid grid-cols-1 divide-y sm:grid-cols-[repeat(auto-fit,minmax(0,1fr))] sm:divide-x sm:divide-y-0",
        className,
      )}
    >
      {children}
    </div>
  );
}
