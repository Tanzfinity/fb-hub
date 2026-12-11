"use client";

import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export type SectionTab = {
  href: string;
  label: string;
  exact?: boolean;
  /** Set by callers with their own rule for the current tab (the area tabs). */
  active?: boolean;
};

/**
 * Pill tabs linking the pages that share one navigation entry. The current one is turquoise
 * with dark ink (as the top tabs); the Open/Snoozed style segmented switch stays ink, so the
 * two kinds of tab look different.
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
      <ul className="flex gap-1.5 py-1.5">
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
                  "flex h-11 items-center rounded-full px-4 text-sm whitespace-nowrap transition-colors sm:h-10",
                  active
                    ? "bg-hero text-hero-foreground font-bold"
                    : "text-foreground hover:bg-surface-muted font-medium",
                )}
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
