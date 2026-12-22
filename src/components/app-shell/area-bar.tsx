"use client";

import { useCallback, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown, LayoutGrid } from "lucide-react";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";
import { AreaDropdown } from "./area-dropdown";
import { CountPill } from "./count-pill";
import { menuButtonProps, useHeaderMenu } from "./header-menu";
import type { HeaderArea, HeaderAreaKey } from "./header-areas";
import type { HeaderLabels, NeedsYouItem, NeedsYouState } from "./header-menu-state";
import { ItemCount } from "./live-badge";
import { NavIcon } from "./nav-link";
import { isNavItemActive } from "./nav-model";
import { useSharedNeeds } from "./needs-provider";
import { sharedNeedsFor } from "./needs-you";

export type LoadNeedsYou = (
  area: HeaderAreaKey,
) => Promise<{ ok: true; items: NeedsYouItem[] } | { ok: false }>;

/**
 * Loads an area's "Needs you" items the first time its dropdown opens (kept for the page view).
 * For people whose home is their department every dropdown shares one read with the page's
 * "Needs attention" and the tab counts (needs-store.ts).
 */
export function useNeedsYou(load?: LoadNeedsYou) {
  const own = useOwnNeedsYou(load);
  const { state, shared, ensure, retry } = useSharedNeeds();
  if (!shared) return own;
  return {
    stateOf: (key: HeaderAreaKey) => sharedNeedsFor(state, key),
    ensure: () => void ensure(),
    retry: () => void retry(),
  };
}

function useOwnNeedsYou(load?: LoadNeedsYou) {
  const [loaded, setLoaded] = useState<Partial<Record<string, NeedsYouState>>>({});
  // Kept for one page view only: after moving to another page the items are read again.
  const pathname = usePathname();
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setLoaded({});
  }
  const fetchFor = useCallback(
    (key: HeaderAreaKey) => {
      if (!load) return;
      setLoaded((s) => ({ ...s, [key]: { status: "loading" } }));
      load(key)
        .then((r) =>
          setLoaded((s) => ({
            ...s,
            [key]: r.ok ? { status: "ready", items: r.items } : { status: "error" },
          })),
        )
        .catch(() => setLoaded((s) => ({ ...s, [key]: { status: "error" } })));
    },
    [load],
  );
  const stateOf = (key: HeaderAreaKey): NeedsYouState =>
    loaded[key] ?? (load ? { status: "loading" } : { status: "ready", items: [] });
  const ensure = (key: HeaderAreaKey) => {
    if (!loaded[key]) fetchFor(key);
  };
  return { stateOf, ensure, retry: fetchFor };
}

const isActive = (area: HeaderArea, pathname: string) =>
  [area.home, ...area.pages].some((p) => isNavItemActive(p, pathname));

/**
 * The area cards under the navy header (owner's 12b menu bar, 17/12/2026; board MB13): one card
 * per business area with its name and a short line, each opening its pages and "Needs you" in one
 * click, then All pages. The cards overlap the foot of the header; the open area's card is filled
 * in its colour. Four to a row below 1280 px, eight from 1280 px.
 */
export function AreaBar({
  areas,
  labels,
  allPagesHref,
  allPages,
  load,
  initialOpen,
}: {
  areas: HeaderArea[];
  labels: HeaderLabels;
  /** Where All pages goes when no panel is given. */
  allPagesHref: string;
  /** The All pages button and panel (replaces the link). */
  allPages?: ReactNode;
  load?: LoadNeedsYou;
  /** Tests only: render with this dropdown open. */
  initialOpen?: HeaderAreaKey;
}) {
  const pathname = usePathname();
  const needs = useNeedsYou(load);
  return (
    <nav aria-label={labels.areasLabel} className="relative z-10 -mt-13 px-4 pb-3 sm:px-8">
      {/* Each dropdown opens under its own card (owner, 21/12/2026), held inside this row. */}
      <div data-area-grid className="relative grid grid-cols-4 gap-2 xl:grid-cols-8 xl:gap-3">
        {areas.map((area, index) => (
          <AreaButton
            key={area.key}
            area={area}
            labels={labels}
            active={isActive(area, pathname)}
            // Before the panel is measured (server render), cards in the right half of their row
            // open from the row's right edge (4 a row below 1280 px, 8 from 1280 px).
            align={index >= 4 || index % 4 >= 2 ? "right" : "left"}
            needs={needs}
            initialOpen={initialOpen === area.key}
          />
        ))}
        {allPages ?? (
          <Link href={allPagesHref} className="area-card bg-surface text-foreground">
            <span aria-hidden className="area-card-tile bg-(image:--icon-disc) text-white">
              <LayoutGrid className="size-5" />
            </span>
            <span className="block text-sm font-extrabold">{labels.allPages}</span>
            <span className="text-muted-foreground block text-xs">{labels.allPagesHint}</span>
          </Link>
        )}
      </div>
    </nav>
  );
}

function AreaButton({
  area,
  labels,
  active,
  align,
  needs,
  initialOpen,
}: {
  area: HeaderArea;
  labels: HeaderLabels;
  active: boolean;
  align: "left" | "right";
  needs: {
    stateOf: (key: HeaderAreaKey) => NeedsYouState;
    ensure: (key: HeaderAreaKey) => void;
    retry: (key: HeaderAreaKey) => void;
  };
  initialOpen: boolean;
}) {
  const { open, toggle, close } = useHeaderMenu(area.key, initialOpen);
  const counted = area.pages.find((p) => p.badge !== undefined || p.liveBadge !== undefined);
  return (
    <div data-header-menu-root={area.key} className="min-w-0">
      <button
        {...menuButtonProps(area.key, open)}
        data-area-button={area.key}
        data-active={active}
        aria-current={active ? "true" : undefined}
        title={labels.names[area.key]}
        onClick={() => {
          if (!open) needs.ensure(area.key);
          toggle();
        }}
        className={cn(
          "header-area area-card",
          `area-${area.key}`,
          active ? "area-card-active" : "bg-surface text-foreground",
        )}
      >
        <span
          aria-hidden
          className={cn("area-card-tile", active ? "bg-white/20" : "area-card-tile-fill")}
        >
          <NavIcon name={area.icon} className="size-5" />
        </span>
        <span className="block text-sm leading-tight font-extrabold">
          {/* Owner, 17/12/2026: the Food & Beverage card has its whole name. */}
          {area.key === "fnb" ? labels.names.fnb : labels.short[area.key]}
        </span>
        <span
          className={cn(
            "block text-xs leading-snug",
            active ? "text-white" : "text-muted-foreground",
          )}
        >
          {labels.hints[area.key]}
        </span>
        {counted ? (
          <span className="absolute top-2 right-2">
            <ItemCount item={counted}>
              {(n) => (
                <>
                  {n ? <span className="sr-only"> ({n})</span> : null}
                  <CountPill count={n} />
                </>
              )}
            </ItemCount>
          </span>
        ) : null}
        <ChevronDown
          aria-hidden
          className={cn(
            "absolute right-2.5 bottom-2.5 size-4 opacity-70 transition-transform",
            open && "rotate-180",
          )}
        />
      </button>
      {open ? (
        <AreaDropdown
          area={area}
          labels={labels}
          needsYou={needs.stateOf(area.key)}
          onRetry={() => needs.retry(area.key)}
          align={align}
          onNavigate={close}
        />
      ) : null}
    </div>
  );
}
