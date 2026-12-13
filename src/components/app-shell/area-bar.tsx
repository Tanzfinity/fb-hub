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

export type LoadNeedsYou = (
  area: HeaderAreaKey | "regulatory",
) => Promise<{ ok: true; items: NeedsYouItem[] } | { ok: false }>;

/** Loads an area's "Needs you" items the first time its dropdown opens (kept for the page view). */
export function useNeedsYou(load?: LoadNeedsYou) {
  const [loaded, setLoaded] = useState<Partial<Record<string, NeedsYouState>>>({});
  // Kept for one page view only: after moving to another page the items are read again.
  const pathname = usePathname();
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setLoaded({});
  }
  const fetchFor = useCallback(
    (key: HeaderAreaKey | "regulatory") => {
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
  const stateOf = (key: HeaderAreaKey | "regulatory"): NeedsYouState =>
    loaded[key] ?? (load ? { status: "loading" } : { status: "ready", items: [] });
  const ensure = (key: HeaderAreaKey | "regulatory") => {
    if (!loaded[key]) fetchFor(key);
  };
  return { stateOf, ensure, retry: fetchFor };
}

const isActive = (area: HeaderArea, pathname: string) =>
  [area.home, ...area.pages].some((p) => isNavItemActive(p, pathname));

/**
 * The second header row (owner, 12/12/2026): one button per business area, each opening its
 * pages and "Needs you" in one click, then All pages. A white row under the band (landing
 * style, board APP0): the open area has a gradient icon disc and a gradient line underneath.
 * Area colours appear here and in the dropdowns only.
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
    <nav
      aria-label={labels.areasLabel}
      className="border-border bg-surface relative flex items-center gap-2 border-b px-4 py-2 sm:px-8"
    >
      {areas.map((area, index) => (
        <AreaButton
          key={area.key}
          area={area}
          labels={labels}
          active={isActive(area, pathname)}
          align={index >= Math.ceil(areas.length / 2) ? "right" : "left"}
          needs={needs}
          initialOpen={initialOpen === area.key}
        />
      ))}
      {allPages ?? (
        <Link
          href={allPagesHref}
          className="border-border text-foreground hover:bg-mist ml-auto flex h-11 shrink-0 items-center gap-2 rounded-xl border px-3 text-sm font-bold"
        >
          <LayoutGrid className="size-4" aria-hidden />
          <span className="max-xl:sr-only">{labels.allPages}</span>
        </Link>
      )}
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
  needs: ReturnType<typeof useNeedsYou>;
  initialOpen: boolean;
}) {
  const { open, toggle, close } = useHeaderMenu(area.key, initialOpen);
  const counted = area.pages.find((p) => p.badge !== undefined || p.liveBadge !== undefined);
  return (
    <div data-header-menu-root={area.key} className="relative min-w-0 flex-auto">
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
          "header-area text-foreground hover:bg-mist relative flex h-11 w-full min-w-0 items-center gap-2 rounded-xl py-1 pr-2 pl-1.5 text-sm transition-colors",
          `area-${area.key}`,
          active ? "area-active-line font-extrabold" : "font-semibold",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-lg",
            // The open area's icon sits on the landing gradient disc; the others keep their tint.
            active ? "bg-(image:--icon-disc) text-white" : "bg-(--area-soft) text-(--area-ink)",
          )}
        >
          <NavIcon name={area.icon} className="size-4.5" />
        </span>
        <span className="min-w-0 flex-1 truncate text-left whitespace-nowrap max-xl:sr-only">
          {labels.short[area.key]}
        </span>
        {counted ? (
          <ItemCount item={counted}>
            {(n) => (
              <>
                {n ? <span className="sr-only"> ({n})</span> : null}
                <CountPill count={n} />
              </>
            )}
          </ItemCount>
        ) : null}
        <ChevronDown
          aria-hidden
          className={cn(
            // Hidden below 1440 px so every area's name fits; aria-expanded still says it opens.
            "size-3.5 shrink-0 opacity-70 transition-transform max-[1439px]:hidden",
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
