"use client";

import { ItemCount } from "./live-badge";

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Popover, Tooltip } from "radix-ui";
import Link from "@/components/ui/link";
import { LogoMark } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { CountPill } from "./count-pill";
import { externalProps, ExternalNote, NavIcon, TopPanelLink, type NavItem } from "./nav-link";
import { activeGroup, isNavItemActive, type NavEntry, type NavModel } from "./nav-model";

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

function RailLink({ item, newTab }: { item: NavItem; newTab?: string }) {
  const active = isNavItemActive(item, usePathname());
  return (
    <Tip label={item.label}>
      <Link
        href={item.href}
        {...externalProps(item)}
        aria-current={active ? "page" : undefined}
        className={cn(ICON_BUTTON, active ? ACTIVE : IDLE)}
      >
        <NavIcon name={item.icon} className="size-5" />
        <span className="sr-only">
          {item.label}
          <ItemCount item={item}>
            {(n) => (n ? <span className="sr-only"> ({n})</span> : null)}
          </ItemCount>
          <ExternalNote item={item} newTab={newTab} />
        </span>
        <ItemCount item={item}>
          {(n) => <CountPill count={n} corner className="-top-1 -right-1" />}
        </ItemCount>
      </Link>
    </Tip>
  );
}

/** Up and down arrows, Home and End move between the fly-out's pages (Tab works too). */
function moveFocus(e: KeyboardEvent<HTMLElement>) {
  const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
  if (!keys.includes(e.key)) return;
  const links = [...e.currentTarget.querySelectorAll<HTMLElement>("a[href]")];
  if (!links.length) return;
  e.preventDefault();
  const at = links.indexOf(document.activeElement as HTMLElement);
  const next =
    e.key === "Home"
      ? 0
      : e.key === "End"
        ? links.length - 1
        : e.key === "ArrowDown"
          ? (at + 1) % links.length
          : (at - 1 + links.length) % links.length;
  links[next]?.focus();
}

/**
 * A group as an icon button opening a fly-out of its pages. Enter or Space opens it and moves focus
 * to the first page; Escape or a click outside closes it, and Escape returns focus to the button.
 */
function RailGroup({
  entry,
  current,
}: {
  entry: Extract<NavEntry, { kind: "group" }>;
  current: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [tip, setTip] = useState(false);
  const counted = entry.items.find((i) => i.badge !== undefined || i.liveBadge !== undefined);
  const panel = useRef<HTMLDivElement>(null);
  // Close after one of its pages is opened.
  const pathname = usePathname();
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setOpen(false);
  }
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Tooltip.Root open={tip && !open} onOpenChange={setTip}>
        <Tooltip.Trigger asChild>
          <Popover.Trigger asChild>
            <button
              type="button"
              // The current page sits in the closed fly-out: the button says it holds it.
              aria-current={current ? "true" : undefined}
              className={cn(ICON_BUTTON, current ? ACTIVE : IDLE)}
            >
              <NavIcon name={entry.icon} className="size-5" />
              <span className="sr-only">
                {entry.label}
                {counted ? (
                  <ItemCount item={counted}>
                    {(n) => (n ? <span className="sr-only"> ({n})</span> : null)}
                  </ItemCount>
                ) : null}
              </span>
              {/* A count inside the closed fly-out (approvals) shows on the group's icon. */}
              {counted ? (
                <ItemCount item={counted}>
                  {(n) => <CountPill count={n} corner className="-top-1 -right-1" />}
                </ItemCount>
              ) : null}
            </button>
          </Popover.Trigger>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content side="right" sideOffset={10} className={TIP}>
            {entry.label}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
      <Popover.Portal>
        <Popover.Content
          ref={panel}
          data-rail-flyout
          side="right"
          align="start"
          sideOffset={12}
          collisionPadding={12}
          aria-label={entry.label}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            panel.current?.querySelector<HTMLElement>("a[href]")?.focus();
          }}
          onKeyDown={moveFocus}
          className="bg-surface text-foreground border-border z-40 w-64 rounded-lg border p-2 shadow-lg"
        >
          <p className="text-muted-foreground px-3.5 pt-1.5 pb-1 text-xs font-semibold">
            {entry.label}
          </p>
          <ul>
            {entry.items.map((item) => (
              <li key={item.href}>
                <TopPanelLink item={item} />
              </li>
            ))}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/**
 * The tablet navigation (768–1279 px): a 72 px navy rail of icons with their names as tooltips.
 * Overview, one-page groups and single pages are links; each group opens a fly-out of its pages.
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
  const current = activeGroup(model, usePathname());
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
                <li key={entry.kind === "group" ? entry.key : entry.item.href}>
                  {entry.kind === "group" ? (
                    <RailGroup entry={entry} current={entry.key === current} />
                  ) : (
                    <RailLink item={entry.item} />
                  )}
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
