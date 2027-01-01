"use client";

import { useEffect, useRef } from "react";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";
import { showOpenTab } from "./show-open-tab";

export type LinkTab = { href: string; label: React.ReactNode; active: boolean };

/** Two addresses of one page, which differ only after the "?". */
const samePage = (a: string, b: string | undefined) => a.split(/[?#]/)[0] === b?.split(/[?#]/)[0];

/**
 * Word tabs made of links, for changing the view of the same page (design 2026-12-23, section 7):
 * the open one is bold with a 3 px line under it and marked `aria-current="page"`. Scrolls
 * sideways on phones, starting with the open tab on screen.
 */
export function LinkTabs({
  tabs,
  label,
  className,
  stay = false,
}: {
  tabs: LinkTab[];
  label: string;
  /** The tabs are pages of their own under one shared top: keep the place there too. */
  stay?: boolean;
  className?: string;
}) {
  const nav = useRef<HTMLElement>(null);
  const open = tabs.find((tab) => tab.active)?.href;
  useEffect(() => showOpenTab(nav.current), [open]);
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
              // Another view of this same page: stay where the tabs are, not back at the top.
              scroll={stay || samePage(tab.href, open) ? false : undefined}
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
