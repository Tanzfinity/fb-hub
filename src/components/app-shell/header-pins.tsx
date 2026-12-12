"use client";

import { usePathname } from "next/navigation";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";
import { CountPill } from "./count-pill";
import { ItemCount } from "./live-badge";
import { NavIcon, type NavItem } from "./nav-link";
import { isNavItemActive } from "./nav-model";

/**
 * The pinned pages beside the logo (Overview, Today, Approvals, Rota; approved board): a
 * segmented strip, the open page raised in white. Labels show from 1024 px; below, icons with
 * their names for screen readers.
 */
export function HeaderPins({ pins, label }: { pins: NavItem[]; label: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="min-w-0">
      <ul className="border-border bg-surface-muted flex items-center gap-0.5 rounded-2xl border p-1">
        {pins.map((pin) => {
          const active = isNavItemActive(pin, pathname);
          return (
            <li key={pin.href}>
              <Link
                href={pin.href}
                aria-current={active ? "page" : undefined}
                title={pin.label}
                className={cn(
                  "flex h-10 items-center gap-2 rounded-xl px-3 text-sm whitespace-nowrap",
                  active
                    ? "bg-surface text-foreground font-extrabold shadow-sm"
                    : "text-foreground hover:bg-surface/70 font-semibold",
                )}
              >
                <NavIcon name={pin.icon} className="size-4 shrink-0" />
                <span className="max-lg:sr-only">{pin.label}</span>
                <ItemCount item={pin}>
                  {(n) => (
                    <>
                      {n ? <span className="sr-only"> ({n})</span> : null}
                      <CountPill count={n} />
                    </>
                  )}
                </ItemCount>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
