"use client";

import { useState, type ReactNode } from "react";
import type { WorkGroup } from "@/core/my-work";
import { cn } from "@/lib/utils";

/**
 * Needs you: three boxes side by side from 768 px. On a phone one box at a time, under word tabs
 * ("Checks 5"), as in the owner's phone picture.
 */
export function NeedsTabs({
  label,
  boxes,
}: {
  label: string;
  boxes: { group: WorkGroup; tab: string; box: ReactNode }[];
}) {
  const [shown, setShown] = useState<WorkGroup>(boxes[0].group);
  return (
    <>
      <div
        role="group"
        aria-label={label}
        className="border-border mt-1 flex gap-5 overflow-x-auto border-b md:hidden"
      >
        {boxes.map(({ group, tab }) => (
          <button
            key={group}
            type="button"
            aria-pressed={shown === group}
            onClick={() => setShown(group)}
            className={cn(
              "min-h-[46px] shrink-0 whitespace-nowrap focus-visible:outline-offset-[-3px]",
              shown === group
                ? "font-bold shadow-[inset_0_-3px_0_var(--accent-text)]"
                : "text-muted-foreground font-medium",
            )}
          >
            {tab}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-stretch gap-4 max-md:mt-3.5">
        {boxes.map(({ group, box }) => (
          <div
            key={group}
            className={cn("flex min-w-0 flex-[1_1_300px]", shown !== group && "max-md:hidden")}
          >
            {box}
          </div>
        ))}
      </div>
    </>
  );
}
