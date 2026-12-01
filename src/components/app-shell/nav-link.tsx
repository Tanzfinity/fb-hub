"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import {
  Bell,
  BookOpen,
  ClipboardCheck,
  GraduationCap,
  Home,
  ListChecks,
  Menu,
  MessagesSquare,
  Settings,
  SquareCheckBig,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";

// Icons are resolved on the client so server components can pass plain strings.
const ICONS: Record<string, LucideIcon> = {
  home: Home,
  settings: Settings,
  actions: ListChecks,
  checklists: ClipboardCheck,
  tasks: SquareCheckBig,
  handovers: MessagesSquare,
  sops: BookOpen,
  staff: Users,
  training: GraduationCap,
  bell: Bell,
  more: Menu,
};

export type NavItem = {
  href: string;
  label: string;
  icon: keyof typeof ICONS;
  exact?: boolean;
  badge?: number;
};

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
        "relative flex h-11 items-center gap-3 rounded-full px-4 text-sm font-semibold transition-colors",
        active
          ? "bg-ink-foreground/10 text-ink-foreground before:bg-accent before:absolute before:top-2.5 before:bottom-2.5 before:left-0 before:w-1 before:rounded-full"
          : "text-ink-muted hover:bg-ink-foreground/5 hover:text-ink-foreground",
      )}
    >
      <Icon className="size-5" aria-hidden />
      <span className="flex-1">{item.label}</span>
      {item.badge ? (
        <span className="bg-accent text-accent-foreground min-w-6 rounded-full px-2 text-center text-xs leading-6 font-bold">
          {item.badge > 99 ? "99+" : item.badge}
        </span>
      ) : null}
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
