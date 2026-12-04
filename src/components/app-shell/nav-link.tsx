"use client";

import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  Bell,
  BookOpen,
  CalendarDays,
  Building2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Home,
  Inbox,
  ListChecks,
  Megaphone,
  Menu,
  MessagesSquare,
  Settings,
  ShieldCheck,
  SquareCheckBig,
  Timer,
  TriangleAlert,
  UserRound,
  Users,
  UtensilsCrossed,
  Sunrise,
  Wrench,
  Package,
  PartyPopper,
  Sparkles,
} from "lucide-react";
import { cn } from "@/lib/utils";

// Icons are resolved on the client so server components can pass plain strings.
const ICONS: Record<string, LucideIcon> = {
  home: Home,
  today: Sunrise,
  settings: Settings,
  actions: ListChecks,
  checklists: ClipboardCheck,
  tasks: SquareCheckBig,
  handovers: MessagesSquare,
  sops: BookOpen,
  properties: Building2,
  staff: Users,
  bell: Bell,
  more: Menu,
  briefings: Megaphone,
  issues: TriangleAlert,
  profile: UserRound,
  approvals: Inbox,
  reports: BarChart3,
  rota: CalendarDays,
  clock: Clock,
  timesheets: Timer,
  allergens: UtensilsCrossed,
  foodSafety: ShieldCheck,
  maintenance: Wrench,
  audits: ClipboardList,
  stock: Package,
  events: PartyPopper,
  assistant: Sparkles,
};

export type NavItem = {
  href: string;
  label: string;
  /** Shorter label for the phone tab bar. */
  short?: string;
  icon: keyof typeof ICONS;
  exact?: boolean;
  badge?: number;
  /** Other path prefixes that belong to this entry (e.g. its section tabs). */
  match?: string[];
  /** Path prefixes that belong to a different entry. */
  exclude?: string[];
};

const under = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

export function isNavItemActive(item: NavItem, pathname: string) {
  if (item.exclude?.some((p) => under(pathname, p))) return false;
  if (item.exact) return pathname === item.href;
  return [item.href, ...(item.match ?? [])].some((p) => under(pathname, p));
}

function useIsActive(item: NavItem) {
  return isNavItemActive(item, usePathname());
}

export function SidebarLink({ item }: { item: NavItem }) {
  const active = useIsActive(item);
  const Icon = ICONS[item.icon];
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      title={item.label}
      className={cn(
        "collapsed:justify-center collapsed:px-0 relative flex h-10 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors",
        active
          ? "bg-primary/8 text-primary before:bg-accent font-semibold before:absolute before:top-2.5 before:bottom-2.5 before:left-0 before:w-1 before:rounded-full"
          : "text-muted-foreground hover:bg-surface-muted hover:text-foreground",
      )}
    >
      <Icon className="size-5 shrink-0" aria-hidden />
      <span className="collapsed:sr-only flex-1 truncate">{item.label}</span>
      {item.badge ? (
        <span className="collapsed:hidden bg-accent text-accent-foreground min-w-6 rounded-md px-2 text-center text-xs leading-6 font-bold">
          {item.badge > 99 ? "99+" : item.badge}
        </span>
      ) : null}
    </Link>
  );
}

export function BottomTabLink({ item }: { item: NavItem }) {
  const active = useIsActive(item);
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
      <span className="relative">
        <Icon className="size-6" aria-hidden />
        {item.badge ? (
          <span
            className="bg-accent text-accent-foreground absolute -top-1.5 -right-2.5 min-w-5 rounded-full px-1 text-center text-[11px] leading-5 font-bold"
            aria-hidden
          >
            {item.badge > 99 ? "99+" : item.badge}
          </span>
        ) : null}
      </span>
      <span className="relative max-w-full truncate px-1">
        {item.short ?? item.label}
        {item.badge ? <span className="sr-only"> ({item.badge})</span> : null}
      </span>
    </Link>
  );
}
