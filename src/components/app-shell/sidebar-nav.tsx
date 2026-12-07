"use client";

import { useId, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { NavIcon, SidebarChildLink, SidebarLink } from "./nav-link";
import { activeGroup, type NavGroupKey, type NavModel } from "./nav-model";
import {
  readOpenGroups,
  serverOpenGroups,
  subscribeOpenGroups,
  writeOpenGroup,
} from "./nav-groups-store";

export type SidebarNavLabels = {
  main: string;
  /** "Show {group} pages": a template, filled in here (functions cannot cross to the client). */
  showGroup: string;
  hideGroup: string;
  newTab: string;
};

function Divider() {
  return <div aria-hidden className="bg-border mx-1.5 my-2.5 h-px shrink-0" />;
}

/**
 * The desktop sidebar's List-style menu: pinned pages, groups that open and
 * close, and the foot. The group holding the current page opens on every
 * navigation; other groups remember being opened on this device.
 */
export function SidebarNav({ model, labels }: { model: NavModel; labels: SidebarNavLabels }) {
  const pathname = usePathname();
  const idBase = useId();
  const stored = useSyncExternalStore(subscribeOpenGroups, readOpenGroups, serverOpenGroups);
  const current = activeGroup(model, pathname);
  // Closing the current page's group lasts until the next navigation.
  const [closed, setClosed] = useState<{ path: string; key: NavGroupKey } | null>(null);

  const isOpen = (key: NavGroupKey) =>
    key === current ? !(closed?.path === pathname && closed.key === key) : stored[key] === true;

  const toggle = (key: NavGroupKey) => {
    const next = !isOpen(key);
    if (key === current) setClosed(next ? null : { path: pathname, key });
    writeOpenGroup(key, next);
  };

  return (
    <nav aria-label={labels.main} className="flex flex-1 flex-col overflow-y-auto px-3 pb-4">
      {/* Without JavaScript the group buttons cannot open, so every group's pages show. */}
      <noscript>
        <style>{"[data-nav-panel]{display:flex!important}"}</style>
      </noscript>
      <ul className="flex flex-col gap-0.5">
        {model.pinned.map((item) => (
          <li key={item.href}>
            <SidebarLink item={item} />
          </li>
        ))}
      </ul>
      <Divider />
      <ul className="flex flex-col gap-0.5">
        {model.entries.map((entry) => {
          if (entry.kind === "link")
            return (
              <li key={entry.item.href}>
                <SidebarLink item={entry.item} />
              </li>
            );
          const open = isOpen(entry.key);
          const panelId = `${idBase}-${entry.key}`;
          const Chevron = open ? ChevronDown : ChevronRight;
          return (
            <li key={entry.key}>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={panelId}
                onClick={() => toggle(entry.key)}
                title={(open ? labels.hideGroup : labels.showGroup).replace("{group}", entry.label)}
                className="text-foreground hover:bg-surface-muted collapsed:hidden flex min-h-11 w-full items-center gap-3 rounded-full px-3.5 py-2.5 text-left text-[15px] leading-snug font-medium transition-colors"
              >
                <NavIcon name={entry.icon} className="text-muted-foreground size-5 shrink-0" />
                <span className="flex-1">{entry.label}</span>
                <Chevron className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
              </button>
              <ul
                id={panelId}
                data-nav-panel
                aria-label={entry.label}
                className={cn(
                  "border-border collapsed:ml-0 collapsed:flex collapsed:gap-0.5 collapsed:border-l-0 collapsed:pl-0 mb-1 ml-6 flex-col gap-0.5 border-l pl-2",
                  open ? "flex" : "hidden",
                )}
              >
                {entry.items.map((item) => (
                  <li key={item.href}>
                    <SidebarChildLink item={item} groupIcon={entry.icon} />
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
      <div className="min-h-4 flex-1" aria-hidden />
      <Divider />
      <ul className="flex flex-col gap-0.5">
        {model.footer.map((item) => (
          <li key={item.href}>
            <SidebarLink item={item} newTab={labels.newTab} />
          </li>
        ))}
      </ul>
    </nav>
  );
}
