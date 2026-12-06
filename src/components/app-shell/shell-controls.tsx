"use client";

import { useRef, useSyncExternalStore, useTransition } from "react";
import { usePathname } from "next/navigation";
import { ChevronRight, MapPin, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { setCurrentProperty } from "@/core/property-actions";
import { isNavItemActive } from "./nav-model";
import type { NavItem } from "./nav-link";

export type NavSection = { label: string; items: NavItem[] };

/* ---------- Collapsible sidebar (icons only), remembered on this device ---------- */

const SIDEBAR_KEY = "fbhub-sidebar";
const sidebarListeners = new Set<() => void>();
const isCollapsed = () => document.documentElement.dataset.sidebar === "collapsed";

export function SidebarToggle({
  collapseLabel,
  expandLabel,
}: {
  collapseLabel: string;
  expandLabel: string;
}) {
  const collapsed = useSyncExternalStore(
    (l) => {
      sidebarListeners.add(l);
      return () => sidebarListeners.delete(l);
    },
    isCollapsed,
    () => false,
  );
  const toggle = () => {
    const next = !isCollapsed();
    if (next) document.documentElement.dataset.sidebar = "collapsed";
    else delete document.documentElement.dataset.sidebar;
    try {
      if (next) localStorage.setItem(SIDEBAR_KEY, "collapsed");
      else localStorage.removeItem(SIDEBAR_KEY);
    } catch {
      // Storage unavailable: the choice lasts for this page view only.
    }
    sidebarListeners.forEach((l) => l());
  };
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <button
      type="button"
      onClick={toggle}
      aria-expanded={!collapsed}
      aria-label={collapsed ? expandLabel : collapseLabel}
      title={collapsed ? expandLabel : collapseLabel}
      className="text-muted-foreground hover:bg-surface-muted hover:text-foreground flex size-9 items-center justify-center rounded-md"
    >
      <Icon className="size-5" aria-hidden />
    </button>
  );
}

/* ---------- Property selector ---------- */

export function PropertySelect({
  orgSlug,
  current,
  properties,
  label,
}: {
  orgSlug: string;
  current: string;
  properties: { id: string; name: string }[];
  label: string;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();
  return (
    <form
      ref={form}
      action={(fd) => startTransition(() => setCurrentProperty(fd))}
      aria-busy={pending}
      className="flex min-w-0 items-center gap-1.5"
    >
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <MapPin className="text-muted-foreground size-4 shrink-0" aria-hidden />
      <label htmlFor="property-select" className="sr-only">
        {label}
      </label>
      <select
        id="property-select"
        name="propertyId"
        defaultValue={current}
        onChange={() => form.current?.requestSubmit()}
        className="border-border bg-surface hover:border-input h-9 max-w-56 min-w-0 truncate rounded-md border pr-7 pl-2 text-sm font-semibold"
      >
        {properties.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <noscript>
        <button type="submit" className="text-sm underline">
          {label}
        </button>
      </noscript>
    </form>
  );
}

/* ---------- Breadcrumbs: section › page, from the navigation ---------- */

export function Breadcrumbs({ sections, label }: { sections: NavSection[]; label: string }) {
  const pathname = usePathname();
  for (const section of sections) {
    const item = section.items.find((i) => isNavItemActive(i, pathname));
    if (!item) continue;
    return (
      <nav aria-label={label} className="hidden min-w-0 md:block">
        <ol className="text-muted-foreground flex items-center gap-1 text-sm">
          <li>{section.label}</li>
          <li aria-hidden>
            <ChevronRight className="size-3.5" />
          </li>
          <li className="text-foreground truncate font-medium" aria-current="page">
            {item.label}
          </li>
        </ol>
      </nav>
    );
  }
  return null;
}
