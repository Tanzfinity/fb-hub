"use client";

import Link from "@/components/ui/link";
import { showOpenTab } from "@/components/ui/show-open-tab";
import { cn } from "@/lib/utils";

/** The first screens a person can choose from, beside the title. One is no choice, so it shows nothing. */
export function ViewSwitch({
  label,
  views,
}: {
  label: string;
  views: { href: string; label: string; active: boolean }[];
}) {
  if (views.length < 2) return null;
  return (
    <nav ref={showOpenTab} aria-label={label} className="max-w-full overflow-x-auto">
      <ul className="border-input bg-surface flex w-max rounded-full border p-0.5">
        {views.map((v) => (
          <li key={v.href}>
            <Link
              href={v.href}
              aria-current={v.active ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center rounded-full px-3 font-semibold whitespace-nowrap sm:px-4",
                v.active ? "bg-ink text-ink-foreground" : "hover:bg-surface-muted",
              )}
            >
              {v.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
