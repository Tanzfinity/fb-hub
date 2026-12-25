"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { followDefault } from "./select-default";

/** A drop-down with the shared arrow (`.select-arrow` in globals.css). */
export function Select({ className, ref, ...props }: React.ComponentProps<"select">) {
  const list = React.useRef<HTMLSelectElement>(null);
  const { value, defaultValue, multiple } = props;
  React.useImperativeHandle(ref, () => list.current!, []);
  // After every render: the saved value may have changed, or its option may have arrived.
  React.useLayoutEffect(() => {
    if (list.current && value === undefined && defaultValue != null && !multiple)
      followDefault(list.current, String(defaultValue));
  });
  return (
    <select
      ref={list}
      className={cn(
        "select-arrow border-input bg-surface text-foreground focus-visible:border-primary flex h-11 w-full truncate rounded-sm border-[1.5px] px-4 pr-10 text-base disabled:cursor-not-allowed disabled:opacity-50 sm:text-[15px]",
        className,
      )}
      // A form reset puts a list driven by state back to that state (useKeptForm).
      data-controlled={value === undefined ? undefined : String(value)}
      {...props}
    />
  );
}
