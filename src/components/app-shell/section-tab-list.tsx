"use client";

import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { CountPill } from "./count-pill";

export type SectionTab = {
  href: string;
  label: string;
  exact?: boolean;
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
 * bold with a 3 px line under it. Counts are grey unless something is late.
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
  if (tabs.length < 2) return null;
  return (
    <nav aria-label={label} className={cn(className, "overflow-x-auto")}>
      <ul className="border-border flex w-max min-w-full gap-6 border-b">
        {tabs.map((tab) => {
          const active =
            tab.active ??
            (tab.exact
              ? pathname === tab.href
              : pathname === tab.href || pathname.startsWith(`${tab.href}/`));
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-11 items-center gap-2 px-1 text-[15px] whitespace-nowrap transition-colors focus-visible:outline-offset-[-3px]",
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
