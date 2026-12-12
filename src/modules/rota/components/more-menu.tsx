"use client";

import { useEffect, useRef } from "react";
import { ChevronDown } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** A menu row: a link or button inside a {@link MoreMenu}. */
export const moreItem =
  "hover:bg-surface-muted focus-visible:ring-ring flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-left text-sm font-medium focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50 sm:min-h-9 [&_svg]:size-4 [&_svg]:shrink-0";

/**
 * The rota's "More" menu (and the small menus in the tools bar): a disclosure that works without
 * script, closed again by Escape or a click outside it. Its content can be server-rendered.
 */
export function MoreMenu({
  label,
  children,
  align = "right",
  summaryClassName,
  panelClassName,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
  align?: "left" | "right";
  summaryClassName?: string;
  panelClassName?: string;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const d = ref.current;
      if (d?.open && !d.contains(e.target as Node)) d.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      const d = ref.current;
      if (e.key === "Escape" && d?.open) {
        d.open = false;
        d.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  return (
    <details ref={ref} className="group/more relative print:hidden">
      <summary
        className={cn(
          summaryClassName ??
            cn(buttonVariants({ variant: "secondary", size: "sm" }), "h-11 w-full sm:h-9"),
          "cursor-pointer list-none [&::-webkit-details-marker]:hidden",
        )}
      >
        {label}
        <ChevronDown
          className="size-4 shrink-0 transition-transform group-open/more:rotate-180"
          aria-hidden
        />
      </summary>
      {/* A chosen link or button closes the menu; the group and sort selects keep it open. */}
      <div
        onClick={(e) => {
          const el = e.target as HTMLElement;
          if (el.closest("a, button") && !el.closest("form") && ref.current)
            ref.current.open = false;
        }}
        className={cn(
          "border-border bg-surface absolute z-40 mt-2 flex max-h-[70vh] w-72 max-w-[calc(100vw-2rem)] flex-col gap-1 overflow-y-auto rounded-xl border p-2 text-sm shadow-lg",
          align === "right" ? "right-0" : "left-0",
          panelClassName,
        )}
      >
        {children}
      </div>
    </details>
  );
}

/** A titled group of rows inside a {@link MoreMenu}. */
export function MoreSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={title} className="flex flex-col gap-0.5 py-1">
      <p
        aria-hidden
        className="text-muted-foreground px-2 pb-1 text-[11px] font-semibold tracking-wide uppercase"
      >
        {title}
      </p>
      {children}
    </div>
  );
}
