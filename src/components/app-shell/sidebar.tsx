"use client";

import { useId, useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import Link from "@/components/ui/link";
import { Logo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { ExternalNote, externalProps, NavIcon, type NavItem } from "./nav-link";
import { activeGroup, isNavItemActive, type NavGroupKey, type NavModel } from "./nav-model";

export type SidebarLabels = {
  /** The navigation landmark's name ("Main"). */
  main: string;
  /** "(opens in a new tab)", read after Help. */
  newTab: string;
};

const ROW =
  "flex min-h-11 w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-[15px] leading-snug transition-colors";
/** The current page: a turquoise pill with navy text and icon (never white on turquoise). */
const ACTIVE = "bg-sidebar-active text-sidebar-active-foreground font-bold";
const IDLE = "text-sidebar-foreground hover:bg-sidebar-foreground/10 font-medium";

function Badge({ count }: { count?: number }) {
  return count ? (
    <span
      aria-hidden
      className="bg-danger-solid text-danger-solid-foreground min-w-6 rounded-full px-2 text-center text-xs leading-5 font-bold tabular-nums"
    >
      {count > 99 ? "99+" : count}
    </span>
  ) : null;
}

/** A page in the sidebar: icon, label and any count. Pages inside a group are indented, without icons. */
function SideLink({ item, newTab, nested }: { item: NavItem; newTab?: string; nested?: boolean }) {
  const active = isNavItemActive(item, usePathname());
  return (
    <Link
      href={item.href}
      {...externalProps(item)}
      aria-current={active ? "page" : undefined}
      className={cn(ROW, nested && "min-h-10 py-2 pl-12 text-sm", active ? ACTIVE : IDLE)}
    >
      {nested ? null : <NavIcon name={item.icon} className="size-5 shrink-0" />}
      <span className="min-w-0 flex-1">
        {item.label}
        {item.badge ? <span className="sr-only"> ({item.badge})</span> : null}
        <ExternalNote item={item} newTab={newTab} />
      </span>
      <Badge count={item.badge} />
    </Link>
  );
}

/**
 * The desktop navigation (1280 px and wider), from the approved boards: a navy column with the
 * brand, the menu (Overview, the groups, the single pages) scrolling on its own, and a foot that
 * stays put with Properties, Settings, Help and the signed-in person. Groups are disclosures
 * (button + list): the one holding the current page starts open.
 */
export function Sidebar({
  model,
  home,
  person,
  labels,
}: {
  model: NavModel;
  home: string;
  person: { name: string; role: string; initials: string };
  labels: SidebarLabels;
}) {
  const pathname = usePathname();
  const idBase = useId();
  const current = activeGroup(model, pathname);
  const [open, setOpen] = useState<ReadonlySet<NavGroupKey>>(
    () => new Set(current ? [current] : []),
  );
  // A page reached in another group opens that group too.
  const [seenGroup, setSeenGroup] = useState(current);
  if (seenGroup !== current) {
    setSeenGroup(current);
    if (current && !open.has(current)) setOpen(new Set([...open, current]));
  }
  const toggle = (key: NavGroupKey) =>
    setOpen((o) => {
      const next = new Set(o);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  return (
    <div
      data-sidebar
      className="bg-sidebar text-sidebar-foreground sticky top-0 hidden h-dvh w-[262px] shrink-0 flex-col self-start [--ring:var(--accent)] xl:flex print:hidden"
    >
      <div className="px-6 pt-6 pb-5">
        <Link href={home} className="inline-flex rounded-md">
          <Logo tone="sidebar" />
        </Link>
      </div>
      <nav aria-label={labels.main} className="flex min-h-0 flex-1 flex-col">
        <div data-sidebar-menu className="min-h-0 flex-1 overflow-y-auto px-4 pt-1 pb-4">
          <ul className="flex flex-col gap-1">
            {model.pinned.map((item) => (
              <li key={item.href}>
                <SideLink item={item} />
              </li>
            ))}
            {model.entries.map((entry) => {
              if (entry.kind === "link")
                return (
                  <li key={entry.item.href}>
                    <SideLink item={entry.item} />
                  </li>
                );
              const listId = `${idBase}-${entry.key}`;
              const isOpen = open.has(entry.key);
              return (
                <li key={entry.key}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={listId}
                    onClick={() => toggle(entry.key)}
                    className={cn(ROW, IDLE, entry.key === current && "font-bold")}
                  >
                    <NavIcon name={entry.icon} className="size-5 shrink-0" />
                    <span className="min-w-0 flex-1">{entry.label}</span>
                    <ChevronDown
                      className={cn(
                        "text-sidebar-muted size-4 shrink-0 transition-transform",
                        isOpen && "rotate-180",
                      )}
                      aria-hidden
                    />
                  </button>
                  <ul id={listId} hidden={!isOpen} className="mt-0.5 flex flex-col gap-0.5">
                    {entry.items.map((item) => (
                      <li key={item.href}>
                        <SideLink item={item} nested />
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
            {model.singles.map((item) => (
              <li key={item.href}>
                <SideLink item={item} />
              </li>
            ))}
          </ul>
        </div>
        <div data-sidebar-foot className="border-sidebar-foreground/15 border-t px-4 pt-3">
          <ul className="flex flex-col gap-1">
            {model.footer.map((item) => (
              <li key={item.href}>
                <SideLink item={item} newTab={labels.newTab} />
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-3 px-2 pt-3 pb-4">
            <span
              aria-hidden
              className="bg-accent text-accent-foreground flex size-11 shrink-0 items-center justify-center rounded-full text-sm font-extrabold"
            >
              {person.initials}
            </span>
            <div className="min-w-0">
              <p className="truncate text-[15px] leading-snug font-semibold" title={person.name}>
                {person.name}
              </p>
              <p
                className="text-sidebar-muted truncate text-[13px] leading-snug"
                title={person.role}
              >
                {person.role}
              </p>
            </div>
          </div>
        </div>
      </nav>
    </div>
  );
}
