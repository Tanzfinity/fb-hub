"use client";

import { useEffect, useRef } from "react";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";

export type LinkTab = { href: string; label: React.ReactNode; active: boolean };

/**
 * Word tabs made of links, for changing the view of the same page (design 2026-12-23, section 7):
 * the open one is bold with a 3 px line under it and marked `aria-current="page"`. Scrolls
 * sideways on phones, starting with the open tab on screen.
 */
export function LinkTabs({
  tabs,
  label,
  className,
}: {
  tabs: LinkTab[];
  label: string;
  className?: string;
}) {
  const nav = useRef<HTMLElement>(null);
  const open = tabs.find((tab) => tab.active)?.href;
  useEffect(() => {
    const row = nav.current;
    const link = row?.querySelector<HTMLElement>("[aria-current=page]");
    if (!row || !link) return;
    const right = link.getBoundingClientRect().right - row.getBoundingClientRect().right;
    if (right > 0) row.scrollLeft += right + 16;
  }, [open]);
  return (
    <nav
      ref={nav}
      aria-label={label}
      // `relative` keeps words for screen readers inside the scrolling row.
      className={cn("relative max-w-full [scrollbar-width:none] overflow-x-auto", className)}
    >
      <ul className="border-border flex w-max min-w-full gap-5 border-b md:gap-7">
        {tabs.map((tab) => (
          <li key={tab.href}>
            <Link
              href={tab.href}
              aria-current={tab.active ? "page" : undefined}
              className={cn(
                "flex min-h-[46px] items-center text-base whitespace-nowrap focus-visible:outline-offset-[-3px]",
                tab.active
                  ? "text-foreground font-bold shadow-[inset_0_-3px_var(--accent-text)]"
                  : "text-muted-foreground hover:text-foreground font-medium",
              )}
            >
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
