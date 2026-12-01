"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import { Home, Settings, ListChecks } from "lucide-react";
import { cn } from "@/lib/utils";

// Icons are resolved on the client so server components can pass plain strings.
const ICONS: Record<string, LucideIcon> = { home: Home, settings: Settings, actions: ListChecks };

export type NavItem = { href: string; label: string; icon: keyof typeof ICONS; exact?: boolean };

function useIsActive(href: string, exact?: boolean) {
  const pathname = usePathname();
  return exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

export function SidebarLink({ item }: { item: NavItem }) {
  const active = useIsActive(item.href, item.exact);
  const Icon = ICONS[item.icon];
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-11 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors",
        active
          ? "bg-primary/8 text-primary"
          : "text-muted-foreground hover:bg-surface-muted hover:text-foreground",
      )}
    >
      <Icon className="size-5" aria-hidden />
      {item.label}
    </Link>
  );
}

export function BottomTabLink({ item }: { item: NavItem }) {
  const active = useIsActive(item.href, item.exact);
  const Icon = ICONS[item.icon];
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-14 flex-1 flex-col items-center justify-center gap-1 text-xs font-medium",
        active ? "text-primary" : "text-muted-foreground",
      )}
    >
      <Icon className="size-6" aria-hidden />
      {item.label}
    </Link>
  );
}
