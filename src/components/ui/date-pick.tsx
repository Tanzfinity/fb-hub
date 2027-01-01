"use client";

import { useId, useRef } from "react";
import { CalendarDays } from "lucide-react";
import { Input, Label } from "@/components/ui/form-controls";
import { useCloseDetails } from "@/components/ui/use-close-details";
import { cn } from "@/lib/utils";

/**
 * The date in the middle of `DateSteps`, as a button that opens a small box with a date field. A
 * plain GET form: everything else in the address is kept, and it works without script.
 */
export function DatePick({
  href,
  name,
  value,
  min,
  max,
  words,
  className,
  children,
}: {
  /** The address on show; the form keeps all of it but `name`. */
  href: string;
  name: string;
  value: string;
  min?: string;
  max?: string;
  /** `choose` is read after the date on the button. */
  words: { choose: string; field: string; show: string };
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useCloseDetails(ref);
  const id = useId();
  const [path, query = ""] = href.split("#")[0].split("?");
  return (
    <details ref={ref} className="relative min-w-0 max-sm:flex-1">
      <summary
        className={cn(className, "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}
      >
        <CalendarDays className="size-4 shrink-0 max-[359px]:hidden print:hidden" aria-hidden />
        {children}
        <span className="sr-only print:hidden">, {words.choose}</span>
      </summary>
      <form
        action={path}
        method="get"
        // Under the button; on a phone in the middle of it, so it stays on the screen.
        className="border-border bg-surface absolute top-full left-1/2 z-40 mt-2 flex w-60 -translate-x-1/2 flex-col gap-3 rounded-xl border p-3 text-sm shadow-lg print:hidden"
      >
        {[...new URLSearchParams(query)]
          .filter(([key]) => key !== name)
          .map(([key, kept], i) => (
            <input key={i} type="hidden" name={key} value={kept} />
          ))}
        <div className="flex flex-col gap-1">
          <Label htmlFor={id}>{words.field}</Label>
          <Input
            // A new date on show starts the field again.
            key={value}
            id={id}
            type="date"
            name={name}
            defaultValue={value}
            min={min}
            max={max}
            required
          />
        </div>
        <button
          type="submit"
          className="bg-primary text-primary-foreground focus-visible:ring-ring inline-flex h-11 cursor-pointer items-center justify-center rounded-[10px] px-4 font-semibold focus-visible:ring-2 focus-visible:outline-none sm:h-10"
        >
          {words.show}
        </button>
      </form>
    </details>
  );
}
