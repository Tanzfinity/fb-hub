"use client";

import { ItemCount, type LiveBadge } from "./live-badge";

import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import {
  BedDouble,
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
  Luggage,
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
  Scale,
  Sparkles,
  Network,
  CalendarClock,
  ConciergeBell,
  Flower2,
  PoundSterling,
  Target,
  TrendingUp,
  Utensils,
  ChefHat,
  Wine,
  Truck,
  PiggyBank,
  Banknote,
  FileCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { isNavItemActive } from "./nav-model";
import { externalProps } from "./shell-values";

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
  inbox: Inbox,
  reports: BarChart3,
  rota: CalendarDays,
  clock: Clock,
  timesheets: Timer,
  allergens: UtensilsCrossed,
  foodSafety: ShieldCheck,
  maintenance: Wrench,
  housekeeping: BedDouble,
  lostProperty: Luggage,
  audits: ClipboardList,
  stock: Package,
  events: PartyPopper,
  regulatory: Scale,
  assistant: Sparkles,
  help: CircleHelp,
  departments: Network,
  requests: CalendarClock,
  // Navigation groups
  briefing: Megaphone,
  operations: ClipboardList,
  people: Users,
  fnb: UtensilsCrossed,
  rooms: Hotel,
  safety: ShieldCheck,
  guests: ConciergeBell,
  spa: Flower2,
  treatments: Sparkles,
  finance: PoundSterling,
  marketing: Target,
  intelligence: TrendingUp,
  // Food & Beverage, Finance and Safety pages
  restaurant: Utensils,
  kitchen: ChefHat,
  bar: Wine,
  suppliers: Truck,
  labour: PiggyBank,
  pay: Banknote,
  haccp: FileCheck,
};

export type NavItem = {
  /** The page's key under `app.menus.pages` (pages of the menus): names its symbol and its line. */
  page?: string;
  href: string;
  label: string;
  icon: keyof typeof ICONS;
  exact?: boolean;
  badge?: number;
  /** A count that arrives after the page (see live-badge.tsx). */
  liveBadge?: LiveBadge;
  /** Other path prefixes that belong to this entry (e.g. its section tabs). */
  match?: string[];
  /** Pages reached from this one, for the search box. */
  inside?: NavItem[];
  /** Path prefixes that belong to a different entry. */
  exclude?: string[];
  /** Opens outside the workspace, in a new tab (Help). */
  external?: boolean;
};

/** A navigation icon by name (names cross from server components as plain strings). */
export function NavIcon({ name, className }: { name: NavItem["icon"]; className?: string }) {
  const Icon = ICONS[name];
  return Icon ? <Icon className={className} aria-hidden /> : null;
}

function useIsActive(item: NavItem) {
  return isNavItemActive(item, usePathname());
}

/** The current page: a turquoise pill with dark ink (never white text on turquoise). */
const CURRENT_PILL = "bg-hero text-hero-foreground font-bold";

export function ExternalNote({ item, newTab }: { item: NavItem; newTab?: string }) {
  return item.external && newTab ? <span className="sr-only"> {newTab}</span> : null;
}

/** A page inside a pop-up panel (the account menu, a rail fly-out). */
export function TopPanelLink({ item, newTab }: { item: NavItem; newTab?: string }) {
  const active = useIsActive(item);
  const Icon = ICONS[item.icon];
  return (
    <Link
      href={item.href}
      {...externalProps(item)}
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
        <ItemCount item={item}>
          {(n) => (n ? <span className="sr-only"> ({n})</span> : null)}
        </ItemCount>
        <ExternalNote item={item} newTab={newTab} />
      </span>
    </Link>
  );
}
