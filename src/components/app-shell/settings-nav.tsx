"use client";

import Link from "@/components/ui/link";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { showOpenTab } from "@/components/ui/show-open-tab";
import { cn } from "@/lib/utils";

export type SettingsNavItem = { href: string; label: string; exact?: boolean };

/** Horizontal, scrollable word tabs for the settings section, in the section-tab style. */
export function SettingsNav({ items, label }: { items: SettingsNavItem[]; label: string }) {
  const pathname = usePathname();
  const row = useRef<HTMLElement>(null);
  useEffect(() => showOpenTab(row.current), [pathname]);
  return (
    <nav ref={row} aria-label={label} className="-mx-4 overflow-x-auto px-4 sm:-mx-1.5 sm:px-1.5">
      <ul className="border-border flex w-max min-w-full gap-6 border-b">
        {items.map((item) => {
          const active = item.exact
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-11 items-center gap-2 px-1 text-[15px] whitespace-nowrap transition-colors focus-visible:outline-offset-[-3px]",
                  active
                    ? "text-foreground font-bold shadow-[inset_0_-3px_var(--accent-text)]"
                    : "text-muted-foreground hover:text-foreground font-medium",
                )}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
