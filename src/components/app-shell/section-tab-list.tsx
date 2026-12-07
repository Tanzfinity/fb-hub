"use client";

import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export type SectionTab = { href: string; label: string; exact?: boolean };

/** Underlined tabs linking the pages that share one navigation entry. */
export function SectionTabList({ tabs, label }: { tabs: SectionTab[]; label: string }) {
  const pathname = usePathname();
  if (tabs.length < 2) return null;
  return (
    <nav aria-label={label} className="border-border -mt-2 overflow-x-auto border-b">
      <ul className="flex gap-1">
        {tabs.map((tab) => {
          const active = tab.exact
            ? pathname === tab.href
            : pathname === tab.href || pathname.startsWith(`${tab.href}/`);
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "-mb-px flex h-11 items-center border-b-[3px] px-3 text-sm whitespace-nowrap",
                  active
                    ? "border-primary text-foreground font-extrabold"
                    : "text-muted-foreground hover:text-foreground border-transparent font-semibold",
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
