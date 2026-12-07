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

/** The current page: a turquoise pill with dark ink (never white text on turquoise). */
const CURRENT_PILL = "bg-hero text-hero-foreground font-bold";

function ExternalNote({ item, newTab }: { item: NavItem; newTab?: string }) {
  return item.external && newTab ? <span className="sr-only"> {newTab}</span> : null;
}

const externalProps = (item: NavItem) =>
  item.external ? { target: "_blank", rel: "noopener" } : undefined;

/**
 * A top-level row in the sidebar: pinned pages, one-page groups and the foot.
 * `variant="list"` is the same row on a page (More, Me): it never collapses to an icon,
 * because the collapsed-sidebar setting is kept for the whole device.
 */
export function SidebarLink({
  item,
  newTab,
  variant = "sidebar",
}: {
  item: NavItem;
  newTab?: string;
  variant?: "sidebar" | "list";
}) {
  const sidebar = variant === "sidebar";
  const active = useIsActive(item);
  const Icon = ICONS[item.icon];
  return (
    <Link
      href={item.href}
      {...externalProps(item)}
      aria-current={active ? "page" : undefined}
      title={item.label}
      className={cn(
        sidebar && "collapsed:justify-center collapsed:px-0",
        "relative flex min-h-11 items-center gap-3 rounded-full px-3.5 py-2.5 text-[15px] leading-snug font-medium transition-colors",
        active ? CURRENT_PILL : "text-foreground hover:bg-surface-muted",
      )}
    >
      <Icon
        className={cn("size-5 shrink-0", active ? "text-hero-foreground" : "text-muted-foreground")}
        aria-hidden
      />
      <span className={cn("flex-1", sidebar && "collapsed:sr-only")}>
        {item.label}
        {item.badge ? <span className="sr-only"> ({item.badge})</span> : null}
        <ExternalNote item={item} newTab={newTab} />
      </span>
      {item.badge ? (
        <span
          aria-hidden
          className={cn(
            sidebar && "collapsed:hidden",
            "bg-ink text-ink-foreground min-w-6 rounded-full px-2 text-center text-xs leading-5 font-bold tabular-nums",
          )}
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
        "collapsed:h-11 collapsed:justify-center collapsed:px-0 relative flex min-h-10 items-center rounded-full px-3.5 py-2 text-sm leading-snug transition-colors",
        active
          ? CURRENT_PILL
          : "text-muted-foreground hover:bg-surface-muted hover:text-foreground font-medium",
      )}
    >
      {Icon ? (
        <Icon
          className={cn(
            "collapsed:block hidden size-5 shrink-0",
            active ? "text-hero-foreground" : "text-muted-foreground",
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
        "flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5",
        active ? CURRENT_PILL : "text-muted-foreground hover:text-foreground font-semibold",
      )}
    >
      <span className="relative">
        <Icon className="size-5" aria-hidden />
        {item.badge ? (
          <span
            className="bg-ink text-ink-foreground absolute -top-1.5 -right-3 min-w-5 rounded-full px-1 text-center text-[11px] leading-5 font-extrabold tabular-nums"
            aria-hidden
          >
            {item.badge > 99 ? "99+" : item.badge}
          </span>
        ) : null}
      </span>
      <span className="relative max-w-full truncate text-[11px] leading-4">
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

/** A pill in the desktop top tabs: pinned pages and one-page groups. */
export function TopTabLink({ item }: { item: NavItem }) {
  const active = useIsActive(item);
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm whitespace-nowrap transition-colors",
        active ? CURRENT_PILL : "text-foreground hover:bg-surface-muted font-medium",
      )}
    >
      <span>
        {item.short ?? item.label}
        {item.badge ? <span className="sr-only"> ({item.badge})</span> : null}
      </span>
      {item.badge ? (
        <span
          aria-hidden
          className="bg-ink text-ink-foreground min-w-6 rounded-full px-2 text-center text-xs leading-5 font-bold tabular-nums"
        >
          {item.badge > 99 ? "99+" : item.badge}
        </span>
      ) : null}
    </Link>
  );
}

/** A page inside a top-tab panel. */
export function TopPanelLink({ item }: { item: NavItem }) {
  const active = useIsActive(item);
  const Icon = ICONS[item.icon];
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-10 items-center gap-3 rounded-full px-3.5 py-2 text-sm leading-snug transition-colors",
        active ? CURRENT_PILL : "text-foreground hover:bg-surface-muted font-medium",
      )}
    >
      {Icon ? (
        <Icon
          className={cn(
            "size-4.5 shrink-0",
            active ? "text-hero-foreground" : "text-muted-foreground",
          )}
          aria-hidden
        />
      ) : null}
      <span>
        {item.label}
        {item.badge ? <span className="sr-only"> ({item.badge})</span> : null}
      </span>
    </Link>
  );
}
