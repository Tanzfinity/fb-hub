"use client";

import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export type SettingsNavItem = { href: string; label: string; exact?: boolean };

/** Horizontal, scrollable pill navigation for the settings section, in the section-tab style (navy boards). */
export function SettingsNav({ items, label }: { items: SettingsNavItem[]; label: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="-mx-4 overflow-x-auto px-4 sm:-mx-1.5 sm:px-1.5">
      <ul className="flex w-max gap-2 py-1.5">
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
                  "flex h-11 items-center rounded-full px-4 text-sm whitespace-nowrap transition-colors sm:h-10",
                  active
                    ? "bg-hero text-hero-foreground focus-visible:outline-foreground font-bold"
                    : "text-foreground hover:bg-surface-muted font-medium",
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
