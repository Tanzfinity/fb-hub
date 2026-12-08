"use client";

import { useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { TopPanelLink, TopTabLink } from "./nav-link";
import { activeGroup, isNavItemActive, type NavEntry, type NavModel } from "./nav-model";

export type TopTabsLabels = {
  main: string;
  more: string;
  /** "Show {group} pages": a template, filled in here (functions cannot cross to the client). */
  showGroup: string;
};

/**
 * How many group tabs show at 1024–1279px; the rest fold into "More".
 * Fixed in classes, not measured: from 1280px every tab shows.
 */
export const VISIBLE_AT_LG = 3;

const TAB =
  "inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-sm whitespace-nowrap transition-colors";
const CURRENT = "bg-hero text-hero-foreground font-bold";
const IDLE = "text-foreground hover:bg-surface-muted font-medium";
const PANEL =
  "bg-surface text-foreground border-border absolute top-full left-0 z-30 mt-2 min-w-60 rounded-lg border p-2 shadow-lg";

const entryKey = (e: NavEntry) => (e.kind === "group" ? e.key : e.item.href);

/**
 * The desktop navigation: pill tabs across the top bar. Pinned pages, one-page
 * groups and single pages are links; each group is a disclosure (button + list of
 * links), not an ARIA menu. Escape closes and returns focus to the tab.
 */
export function TopTabs({ model, labels }: { model: NavModel; labels: TopTabsLabels }) {
  const pathname = usePathname();
  // Single pages (Tasks, Approvals, Reports) sit after the groups as plain tabs.
  const entries: NavEntry[] = [
    ...model.entries,
    ...model.singles.map((item) => ({ kind: "link" as const, item })),
  ];
  const idBase = useId();
  const current = activeGroup(model, pathname);
  const [open, setOpen] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);

  // Close on navigation.
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setOpen(null);
  }

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(null);
      document.getElementById(`${idBase}-${open}-tab`)?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, idBase]);

  const toggle = (key: string) => setOpen((o) => (o === key ? null : key));

  const folding = entries.slice(VISIBLE_AT_LG);
  const moreCurrent = folding.some((e) =>
    e.kind === "group" ? e.key === current : isNavItemActive(e.item, pathname),
  );
  const moreId = `${idBase}-more`;

  return (
    <nav
      ref={root}
      aria-label={labels.main}
      onBlur={(e) => {
        if (e.relatedTarget && !root.current?.contains(e.relatedTarget as Node)) setOpen(null);
      }}
    >
      <ul className="flex items-center gap-0.5">
        {model.pinned.map((item) => (
          <li key={item.href}>
            <TopTabLink item={item} />
          </li>
        ))}
        {entries.map((entry, i) => {
          const fold = i >= VISIBLE_AT_LG;
          if (entry.kind === "link")
            return (
              <li key={entry.item.href} className={fold ? "hidden xl:block" : undefined}>
                <TopTabLink item={entry.item} />
              </li>
            );
          const panelId = `${idBase}-${entry.key}`;
          const isOpen = open === entry.key;
          return (
            <li key={entry.key} className={fold ? "hidden xl:block" : undefined}>
              <div className="relative">
                <button
                  id={`${idBase}-${entry.key}-tab`}
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  // The current page's link sits in a closed panel: the tab says it holds it.
                  aria-current={entry.key === current ? "true" : undefined}
                  title={labels.showGroup.replace("{group}", entry.label)}
                  onClick={() => toggle(entry.key)}
                  className={cn(TAB, entry.key === current ? CURRENT : IDLE)}
                >
                  <span>{entry.label}</span>
                  <ChevronDown
                    className={cn("size-3.5 transition-transform", isOpen && "rotate-180")}
                    aria-hidden
                  />
                </button>
                <ul id={panelId} hidden={!isOpen} aria-label={entry.label} className={PANEL}>
                  {entry.items.map((item) => (
                    <li key={item.href}>
                      <TopPanelLink item={item} />
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          );
        })}
        {folding.length > 0 ? (
          <li className="relative xl:hidden">
            <button
              id={`${idBase}-more-tab`}
              type="button"
              aria-expanded={open === "more"}
              aria-controls={moreId}
              aria-current={moreCurrent ? "true" : undefined}
              onClick={() => toggle("more")}
              className={cn(TAB, moreCurrent ? CURRENT : IDLE)}
            >
              <span>{labels.more}</span>
              <ChevronDown
                className={cn("size-3.5 transition-transform", open === "more" && "rotate-180")}
                aria-hidden
              />
            </button>
            <div id={moreId} hidden={open !== "more"} className={cn(PANEL, "w-64")}>
              {folding.map((entry) =>
                entry.kind === "link" ? (
                  <ul key={entryKey(entry)}>
                    <li>
                      <TopPanelLink item={entry.item} />
                    </li>
                  </ul>
                ) : (
                  <section key={entryKey(entry)} aria-label={entry.label}>
                    <p className="text-muted-foreground px-3.5 pt-2 pb-1 text-xs font-semibold">
                      {entry.label}
                    </p>
                    <ul>
                      {entry.items.map((item) => (
                        <li key={item.href}>
                          <TopPanelLink item={item} />
                        </li>
                      ))}
                    </ul>
                  </section>
                ),
              )}
            </div>
          </li>
        ) : null}
      </ul>
    </nav>
  );
}
