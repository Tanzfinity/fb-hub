"use client";

import { useEffect, useRef } from "react";
import Link from "@/components/ui/link";
import { showOpenTab } from "@/components/ui/show-open-tab";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { CountPill } from "./count-pill";

export type SectionTab = {
  href: string;
  label: string;
  exact?: boolean;
  /** Other addresses that this tab stands for. */
  also?: string[];
  /** Set by callers with their own rule for the current tab (the area tabs). */
  active?: boolean;
  /** Open items for this section (area tabs); 0 or none shows nothing. */
  count?: number;
  /** The count in words for screen readers ("3 to do"). */
  countLabel?: string;
  /** Something counted is overdue: the count is soft red instead of grey. */
  late?: boolean;
};

/**
 * Word tabs linking the pages that share one menu entry (design 2026-12-23): the open one is
 * bold with a 3 px line under it. Counts are grey unless something is late. Scrolls sideways on
 * phones, starting with the open tab on screen; from 768 px a long row goes on to a second line, so
 * nothing is cut off.
 */
export function SectionTabList({
  tabs,
  label,
  className = "-mt-3 -mb-1",
}: {
  tabs: SectionTab[];
  label: string;
  /** Spacing around the row (default: tucked under a page header). */
  className?: string;
}) {
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);
  useEffect(() => showOpenTab(nav.current), [pathname]);
  if (tabs.length < 2) return null;
  return (
    <nav ref={nav} aria-label={label} className={cn(className, "overflow-x-auto")}>
      <ul className="border-border flex w-max min-w-full gap-x-7 border-b md:w-full md:flex-wrap">
        {tabs.map((tab) => {
          const active =
            tab.active ??
            (tab.exact
              ? pathname === tab.href
              : [tab.href, ...(tab.also ?? [])].some(
                  (href) => pathname === href || pathname.startsWith(`${href}/`),
                ));
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-[46px] items-center gap-2 text-base whitespace-nowrap transition-colors focus-visible:outline-offset-[-3px]",
                  active
                    ? "text-foreground font-bold shadow-[inset_0_-3px_var(--accent-text)]"
                    : "text-muted-foreground hover:text-foreground font-medium",
                )}
              >
                {tab.label}
                {tab.count ? (
                  <>
                    <CountPill count={tab.count} tone={tab.late ? "late" : "neutral"} />
                    {tab.countLabel ? <span className="sr-only">, {tab.countLabel}</span> : null}
                  </>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
