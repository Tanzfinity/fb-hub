import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/feedback";
import { IconCircle } from "@/components/ui/icon-circle";

type BadgeTone = NonNullable<React.ComponentProps<typeof Badge>["tone"]>;

/** One headline figure with an icon, for use inside a `StatTileRow` in a single Card. */
export function StatTile({
  icon,
  tone = "accent",
  label,
  qualifier,
  value,
  pill,
  footnote,
  className,
}: {
  icon: LucideIcon;
  tone?: React.ComponentProps<typeof IconCircle>["tone"];
  label: string;
  qualifier?: string;
  value: React.ReactNode;
  pill?: { text: string; tone: BadgeTone };
  footnote?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-start gap-3 p-4", className)}>
      <IconCircle icon={icon} tone={tone} size="md" />
      <div className="min-w-0">
        <p className="text-muted-foreground text-[13px]">
          {label}
          {qualifier ? <span className="ml-1 text-xs">{qualifier}</span> : null}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-2">
          <span className="text-foreground text-[26px] leading-tight font-bold tracking-tight">
            {value}
          </span>
          {pill ? <Badge tone={pill.tone}>{pill.text}</Badge> : null}
        </p>
        {footnote ? <p className="text-muted-foreground mt-0.5 text-xs">{footnote}</p> : null}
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
