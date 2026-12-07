import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/feedback";
import { IconCircle } from "@/components/ui/icon-circle";

type BadgeTone = NonNullable<React.ComponentProps<typeof Badge>["tone"]>;

/**
 * One headline figure with an icon, for use inside a `StatTileRow` in a single Card.
 * `period` names the window the figure covers (Now, Today, Last 7 days…). The `hero` variant
 * is the turquoise card used once per page for the figure that matters most.
 */
export function StatTile({
  icon,
  tone = "accent",
  label,
  qualifier,
  value,
  pill,
  footnote,
  period,
  variant = "plain",
  className,
}: {
  icon: LucideIcon;
  tone?: React.ComponentProps<typeof IconCircle>["tone"];
  label: string;
  qualifier?: string;
  value: React.ReactNode;
  pill?: { text: string; tone: BadgeTone };
  footnote?: React.ReactNode;
  period?: string;
  variant?: "plain" | "hero";
  className?: string;
}) {
  const hero = variant === "hero";
  return (
    <div
      className={cn(
        "flex items-start gap-3 p-4 sm:p-5",
        hero && "bg-hero text-hero-foreground rounded-(--radius-card-phone) sm:rounded-lg",
        className,
      )}
    >
      {hero ? (
        <span className="bg-hero-foreground/10 inline-flex size-11 shrink-0 items-center justify-center rounded-full [&_svg]:size-5">
          {React.createElement(icon, { "aria-hidden": true })}
        </span>
      ) : (
        <IconCircle icon={icon} tone={tone} size="md" />
      )}
      <div className="min-w-0">
        <p className={cn("text-[13px] font-semibold", !hero && "text-muted-foreground")}>
          {label}
          {qualifier ? <span className="ml-1 font-normal">{qualifier}</span> : null}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "text-[28px] leading-tight font-extrabold tracking-tight tabular-nums",
              !hero && "text-foreground",
            )}
          >
            {value}
          </span>
          {pill ? (
            <Badge tone={pill.tone} className={hero ? "bg-surface" : undefined}>
              {pill.text}
            </Badge>
          ) : null}
        </p>
        {footnote || period ? (
          <p className={cn("mt-0.5 text-xs", !hero && "text-muted-foreground")}>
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
