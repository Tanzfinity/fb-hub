import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * The heading of a section that is not itself a box (design 2026-12-23): plain bold words, a quiet
 * count after them, at most one line under it and an action on the right. Pass `id` so the section
 * can use `aria-labelledby`. A list gets its heading from `ListRows title`, not from this.
 */
export function SectionHeading({
  id,
  title,
  description,
  count,
  action,
  className,
}: {
  id?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  /** A quiet count after the title (0 is shown; null or undefined is not). */
  count?: number | string | null;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-x-4 gap-y-2", className)}>
      <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
        <h2
          id={id}
          className="text-foreground flex min-w-0 items-center gap-2 text-[17px] leading-[1.45] font-bold"
        >
          <span className="min-w-0 break-words">{title}</span>
          {count !== undefined && count !== null ? (
            <span className="text-muted-foreground font-semibold tabular-nums">{count}</span>
          ) : null}
        </h2>
        {description ? <p className="text-muted-foreground text-sm">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
