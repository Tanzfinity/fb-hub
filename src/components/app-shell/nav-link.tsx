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
  CircleHelp,
  ClipboardList,
  Clock,
  Home,
  Hotel,
  LayoutGrid,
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
  Sun,
  Wrench,
  Package,
  PartyPopper,
  Sparkles,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { isNavItemActive } from "./nav-model";

// Icons are resolved on the client so server components can pass plain strings.
const ICONS: Record<string, LucideIcon> = {
  home: Home,
  overview: LayoutGrid,
  today: Sun,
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
  help: CircleHelp,
  // Navigation groups
  shift: ClipboardList,
  safety: ShieldCheck,
  people: Users,
  property: Hotel,
  knowHow: BookOpen,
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
  /** Opens outside the workspace, in a new tab (Help). */
  external?: boolean;
};

function useIsActive(item: NavItem) {
  return isNavItemActive(item, usePathname());
}

/** The 3 px teal edge bar that marks the current page, on the sidebar's right edge. */
const CURRENT_BAR =
  "after:bg-accent after:absolute after:top-1.5 after:-right-3 after:bottom-1.5 after:w-[3px] after:rounded-full";

function ExternalNote({ item, newTab }: { item: NavItem; newTab?: string }) {
  return item.external && newTab ? <span className="sr-only"> {newTab}</span> : null;
}

const externalProps = (item: NavItem) =>
  item.external ? { target: "_blank", rel: "noopener" } : undefined;

/** A top-level row in the sidebar: pinned pages, one-page groups and the foot. */
export function SidebarLink({ item, newTab }: { item: NavItem; newTab?: string }) {
  const active = useIsActive(item);
  const Icon = ICONS[item.icon];
  return (
    <Link
      href={item.href}
      {...externalProps(item)}
      aria-current={active ? "page" : undefined}
      title={item.label}
      className={cn(
        "collapsed:justify-center collapsed:px-0 relative flex min-h-10 items-center gap-3 rounded-sm px-3 py-2 text-sm leading-snug font-medium transition-colors",
        active
          ? cn("bg-tint text-tint-foreground font-semibold", CURRENT_BAR)
          : "text-foreground hover:bg-surface-muted",
      )}
    >
      <Icon
        className={cn(
          "size-[18px] shrink-0",
          active ? "text-accent-text" : "text-muted-foreground",
        )}
        aria-hidden
      />
      <span className="collapsed:sr-only flex-1">
        {item.label}
        {item.badge ? <span className="sr-only"> ({item.badge})</span> : null}
        <ExternalNote item={item} newTab={newTab} />
      </span>
      {item.badge ? (
        <span
          aria-hidden
          className="collapsed:hidden bg-primary text-primary-foreground min-w-6 rounded-full px-2 text-center text-[11px] leading-5 font-bold"
        >
          {item.badge > 99 ? "99+" : item.badge}
        </span>
      ) : null}
    </Link>
  );
}

/**
 * A page inside a sidebar group: no icon, smaller text, on the group's guide line.
 * With the sidebar collapsed to icons it shows its group's icon instead.
 */
export function SidebarChildLink({ item, groupIcon }: { item: NavItem; groupIcon: string }) {
  const active = useIsActive(item);
  const Icon = ICONS[groupIcon];
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      title={item.label}
      className={cn(
        "collapsed:h-10 collapsed:justify-center collapsed:px-0 collapsed:text-sm relative flex min-h-[34px] items-center rounded-sm px-3 py-[7px] text-[13px] leading-snug transition-colors",
        active
          ? cn("bg-tint text-tint-foreground font-semibold", CURRENT_BAR)
          : "text-muted-foreground hover:bg-surface-muted hover:text-foreground",
      )}
    >
      {Icon ? (
        <Icon
          className={cn(
            "collapsed:block hidden size-[18px] shrink-0",
            active ? "text-accent-text" : "text-muted-foreground",
          )}
          aria-hidden
        />
      ) : null}
      <span className="collapsed:sr-only">
        {item.label}
        {item.badge ? <span className="sr-only"> ({item.badge})</span> : null}
      </span>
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

/** One of the navigation icons by name, for pieces that are not links. */
export function NavIcon({ name, className }: { name: string; className?: string }) {
  const Icon = ICONS[name];
  return Icon ? <Icon className={className} aria-hidden /> : null;
}
