"use client";

import { ItemCount } from "./live-badge";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Sparkles } from "lucide-react";
import Link from "@/components/ui/link";
import { Logo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { CountPill } from "./count-pill";
import { ExternalNote, externalProps, NavIcon, type NavItem } from "./nav-link";
import { activeGroup, areaLink, countedPage, isNavItemActive, type NavModel } from "./nav-model";

export type SidebarLabels = {
  /** The navigation landmark's name ("Main"). */
  main: string;
  /** "(opens in a new tab)", read after Help. */
  newTab: string;
  /** The tag on a domain with no module yet ("Soon"). */
  soon: string;
  /** The Assistant card's title and button. */
  assistantTitle: string;
  assistantCta: string;
};

const ROW =
  "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[15px] leading-snug transition-colors";
/** The current page: a turquoise pill with navy text and icon (never white on turquoise). */
const ACTIVE = "bg-sidebar-active text-sidebar-active-foreground font-bold";
const IDLE = "text-sidebar-foreground hover:bg-sidebar-foreground/10 font-medium";

/** The compact foot rows: 36 px (above the 24 px WCAG 2.2 minimum; desktop pointers only). */
const FOOT_ROW = "min-h-9 gap-2.5 rounded-lg py-1.5 text-sm";

/**
 * A page in the sidebar: icon, label and any count. Pages inside a group are indented, without
 * icons; foot pages are compact rows.
 */
function SideLink({
  item,
  newTab,
  foot,
  active: forced,
  count,
}: {
  item: NavItem;
  newTab?: string;
  foot?: boolean;
  /** Set for an area: lit while any of its pages is open. */
  active?: boolean;
  /** The page whose live count the row shows (an area shows its counted section's). */
  count?: NavItem;
}) {
  const pathname = usePathname();
  const active = forced ?? isNavItemActive(item, pathname);
  const counted = count ?? item;
  return (
    <Link
      href={item.href}
      {...externalProps(item)}
      aria-current={active ? "page" : undefined}
      className={cn(ROW, foot && FOOT_ROW, active ? ACTIVE : IDLE)}
    >
      <NavIcon name={item.icon} className={cn("shrink-0", foot ? "size-4.5" : "size-5")} />
      <span className="min-w-0 flex-1">
        {item.label}
        <ItemCount item={counted}>
          {(n) => (n ? <span className="sr-only"> ({n})</span> : null)}
        </ItemCount>
        <ExternalNote item={item} newTab={newTab} />
      </span>
      <ItemCount item={counted}>{(n) => <CountPill count={n} />}</ItemCount>
    </Link>
  );
}

type Cues = { top: boolean; bottom: boolean };

/**
 * Whether the scrolling menu has pages hidden above or below, for the fade cues. Updated on scroll
 * and whenever the menu or its contents change size (a group opening, the window resizing).
 */
function useScrollCues() {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLUListElement>(null);
  const [cues, setCues] = useState<Cues>({ top: false, bottom: false });
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const update = () => {
      const top = el.scrollTop > 1;
      const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
      setCues((c) => (c.top === top && c.bottom === bottom ? c : { top, bottom }));
    };
    // The observer also reports the first size, so the cues are right after the first paint.
    const observer = new ResizeObserver(update);
    observer.observe(el);
    if (content.current) observer.observe(content.current);
    el.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, []);
  return { scroller, content, cues };
}

/** A fade in the sidebar colour at one edge of the menu while pages are hidden past it (decorative). */
function ScrollCue({ edge, visible }: { edge: "top" | "bottom"; visible: boolean }) {
  return (
    <div
      aria-hidden
      data-scroll-cue={edge}
      data-visible={visible}
      className={cn(
        "from-sidebar pointer-events-none absolute inset-x-0 h-10 to-transparent transition-opacity duration-200 motion-reduce:transition-none",
        edge === "top" ? "top-0 bg-linear-to-b" : "bottom-0 bg-linear-to-t",
        visible ? "opacity-100" : "opacity-0",
      )}
    />
  );
}

/**
 * The desktop navigation (1280 px and wider), from the approved boards: a navy column with the
 * brand, the menu (Overview, the groups, the single pages) scrolling on its own, and a foot that
 * stays put with Properties, Settings, Help and the signed-in person. Each area is one link to
 * its home (its dashboard, Today, or its one page); its sections are tabs on its pages
 * (owner, 11/12/2026), so the menu fits a laptop screen.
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
  const current = activeGroup(model, pathname);
  const { scroller, content, cues } = useScrollCues();
  // The compact Assistant card shows only when the Assistant is in this person's menu.
  const assistant = [
    ...model.pinned,
    ...model.entries.flatMap((e) =>
      e.kind === "group" ? e.items : e.kind === "link" ? [e.item] : [],
    ),
  ].find((i) => i.icon === "assistant");

  return (
    <div
      data-sidebar
      className="bg-sidebar crystal-glass crystal-panel text-sidebar-foreground sticky top-3 my-3 ml-3 hidden h-[calc(100dvh-1.5rem)] w-[262px] shrink-0 flex-col self-start overflow-hidden rounded-3xl [--ring:var(--accent)] xl:flex print:hidden"
    >
      <div className="px-6 pt-4 pb-3">
        <Link href={home} className="inline-flex rounded-md">
          <Logo tone="sidebar" />
        </Link>
      </div>
      <nav aria-label={labels.main} className="flex min-h-0 flex-1 flex-col">
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            ref={scroller}
            data-sidebar-menu
            className="min-h-0 flex-1 overflow-y-auto px-3 pt-1 pb-2"
          >
            <ul ref={content} className="flex flex-col gap-1">
              {model.pinned.map((item) => (
                <li key={item.href}>
                  <SideLink item={item} />
                </li>
              ))}
              {model.entries.map((entry) => {
                if (entry.kind === "soon")
                  return (
                    <li
                      key={entry.key}
                      data-soon
                      className={cn(ROW, "text-sidebar-muted font-medium")}
                    >
                      <NavIcon name={entry.icon} className="size-5 shrink-0" />
                      <span className="min-w-0 flex-1">{entry.label}</span>
                      <span className="border-sidebar-foreground/25 shrink-0 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold">
                        {labels.soon}
                      </span>
                    </li>
                  );
                return (
                  <li key={entry.key}>
                    <SideLink
                      item={areaLink(entry)}
                      active={
                        entry.key === current ||
                        (entry.kind === "link" && isNavItemActive(entry.item, pathname))
                      }
                      count={countedPage(entry)}
                    />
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
          <ScrollCue edge="top" visible={cues.top} />
          <ScrollCue edge="bottom" visible={cues.bottom} />
        </div>
        {assistant ? (
          <div
            data-sidebar-assistant
            className="border-ai-edge bg-ai-surface text-foreground mx-3 mb-2 rounded-2xl border px-3 pt-2.5 pb-3 shadow-lg"
          >
            <p className="flex items-center gap-2 text-sm font-bold">
              <span
                aria-hidden
                className="bg-surface text-accent-text flex size-7 shrink-0 items-center justify-center rounded-full shadow-[0_0_10px_var(--accent)]"
              >
                <Sparkles className="size-4" />
              </span>
              {labels.assistantTitle}
            </p>
            <Link
              href={assistant.href}
              className="gloss-ink bg-ink text-ink-foreground mt-2 flex min-h-9 items-center justify-center rounded-full text-sm font-bold"
            >
              {labels.assistantCta}
            </Link>
          </div>
        ) : null}
        <div data-sidebar-foot className="border-sidebar-foreground/15 border-t px-3 pt-1.5">
          <ul className="flex flex-col gap-0.5">
            {model.footer.map((item) => (
              <li key={item.href}>
                <SideLink item={item} newTab={labels.newTab} foot />
              </li>
            ))}
          </ul>
        </div>
      </nav>
      <div data-sidebar-person className="flex items-center gap-2.5 px-6 pt-2 pb-3">
        <span
          aria-hidden
          className="bg-accent text-accent-foreground flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-extrabold"
        >
          {person.initials}
        </span>
        <div className="min-w-0 leading-tight">
          <p className="truncate text-sm font-semibold" title={person.name}>
            {person.name}
          </p>
          <p className="text-sidebar-muted truncate text-xs" title={person.role}>
            {person.role}
          </p>
        </div>
      </div>
    </div>
  );
}
