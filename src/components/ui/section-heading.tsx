import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/feedback";
import { LIST_ICON_TONE } from "@/components/ui/list-row";
import { cn } from "@/lib/utils";

/**
 * The heading of a section on a page (navy boards): an `h2` at the card-title size (18px
 * semibold), with an optional tinted icon, a neutral count pill, a muted description and an
 * action on the right that wraps below on phones. Pass `id` so the section can use
 * `aria-labelledby`.
 */
export function SectionHeading({
  id,
  title,
  description,
  icon: Icon,
  iconTone = "accent",
  count,
  action,
  className,
}: {
  id?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: LucideIcon;
  iconTone?: keyof typeof LIST_ICON_TONE;
  /** A count shown as a neutral pill after the title (0 is shown; null or undefined is not). */
  count?: number | string | null;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-x-4 gap-y-2", className)}>
      <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
        <h2
          id={id}
          className="text-foreground flex min-w-0 items-center gap-2 text-lg leading-6 font-semibold tracking-tight"
        >
          {Icon ? (
            <span
              className={cn(
                "inline-flex size-9 shrink-0 items-center justify-center rounded-full [&_svg]:size-4",
                LIST_ICON_TONE[iconTone],
              )}
            >
              <Icon aria-hidden />
            </span>
          ) : null}
          <span className="min-w-0 break-words">{title}</span>
          {count !== undefined && count !== null ? <Badge tone="neutral">{count}</Badge> : null}
        </h2>
        {description ? <p className="text-muted-foreground text-sm">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
