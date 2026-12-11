"use client";

import { ItemCount } from "./live-badge";

import { type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Tooltip } from "radix-ui";
import Link from "@/components/ui/link";
import { LogoMark } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { CountPill } from "./count-pill";
import { externalProps, ExternalNote, NavIcon, type NavItem } from "./nav-link";
import { activeGroup, areaLink, countedPage, isNavItemActive, type NavModel } from "./nav-model";

export type NavRailLabels = {
  /** The navigation landmark's name ("Main"). */
  main: string;
  /** The product name, naming the brand mark's link home. */
  brand: string;
  /** "(opens in a new tab)", read after Help. */
  newTab: string;
};

const ICON_BUTTON =
  "relative flex size-12 shrink-0 items-center justify-center rounded-xl transition-colors";
const ACTIVE = "bg-sidebar-active text-sidebar-active-foreground";
const IDLE = "text-sidebar-foreground hover:bg-sidebar-foreground/10";
const TIP =
  "bg-ink text-ink-foreground z-50 rounded-md px-2.5 py-1.5 text-sm font-semibold shadow-lg";

/** The name beside an icon, on hover or keyboard focus (the icon's own name is in sr-only text). */
function Tip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content side="right" sideOffset={10} className={TIP}>
          {label}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

function RailLink({
  item,
  newTab,
  active: holds,
  count = item,
}: {
  item: NavItem;
  newTab?: string;
  /** Set for an area: lit while the current page is one of its sections. */
  active?: boolean;
  /** The page whose count shows on the icon (an area shows its counted section's). */
  count?: NavItem;
}) {
  const pathname = usePathname();
  const active = holds ?? isNavItemActive(item, pathname);
  // An area holding the current page says so; a page link says it is the page.
  const current = active ? (holds === undefined ? "page" : "true") : undefined;
  return (
    <Tip label={item.label}>
      <Link
        href={item.href}
        {...externalProps(item)}
        aria-current={current}
        className={cn(ICON_BUTTON, active ? ACTIVE : IDLE)}
      >
        <NavIcon name={item.icon} className="size-5" />
        <span className="sr-only">
          {item.label}
          <ItemCount item={count}>
            {(n) => (n ? <span className="sr-only"> ({n})</span> : null)}
          </ItemCount>
          <ExternalNote item={item} newTab={newTab} />
        </span>
        <ItemCount item={count}>
          {(n) => <CountPill count={n} corner className="-top-1 -right-1" />}
        </ItemCount>
      </Link>
    </Tip>
  );
}

/**
 * The tablet navigation (768–1279 px): a 72 px navy rail of icons with their names as tooltips.
 * Every icon is a link: each area opens its home, whose sections show as tabs (owner, 11/12/2026).
 * The foot (Properties, Settings, Help) stays at the bottom while the icons above scroll.
 */
export function NavRail({
  model,
  home,
  labels,
}: {
  model: NavModel;
  home: string;
  labels: NavRailLabels;
}) {
  const pathname = usePathname();
  const current = activeGroup(model, pathname);
  return (
    <div
      data-rail
      className="bg-sidebar crystal-glass crystal-glass-right text-sidebar-foreground sticky top-0 hidden h-dvh w-[72px] shrink-0 flex-col items-center self-start [--ring:var(--accent)] md:flex xl:hidden print:hidden"
    >
      <Tooltip.Provider delayDuration={300}>
        <Link href={home} aria-label={labels.brand} className="mt-5 mb-3 shrink-0 rounded-lg">
          <LogoMark className="size-10" />
        </Link>
        <nav aria-label={labels.main} className="flex min-h-0 w-full flex-1 flex-col">
          <ul className="flex min-h-0 flex-1 flex-col items-center gap-1.5 overflow-y-auto px-3 py-2">
            {model.pinned.map((item) => (
              <li key={item.href}>
                <RailLink item={item} />
              </li>
            ))}
            {model.entries.map((entry) =>
              entry.kind === "soon" ? null : (
                <li key={entry.key}>
                  <RailLink
                    item={areaLink(entry)}
                    active={
                      entry.key === current ||
                      (entry.kind === "link" && isNavItemActive(entry.item, pathname))
                    }
                    count={countedPage(entry)}
                  />
                </li>
              ),
            )}
            {model.singles.map((item) => (
              <li key={item.href}>
                <RailLink item={item} />
              </li>
            ))}
          </ul>
          <ul className="border-sidebar-foreground/15 flex shrink-0 flex-col items-center gap-1.5 border-t px-3 pt-3 pb-5">
            {model.footer.map((item) => (
              <li key={item.href}>
                <RailLink item={item} newTab={labels.newTab} />
              </li>
            ))}
          </ul>
        </nav>
      </Tooltip.Provider>
    </div>
  );
}
