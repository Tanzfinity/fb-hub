"use client";

import { useId, useState } from "react";
import { X } from "lucide-react";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";
import { BottomSheet } from "./bottom-sheet";
import { CountPill } from "./count-pill";
import { useNeedsYou, type LoadNeedsYou } from "./area-bar";
import type { HeaderArea, HeaderAreaKey } from "./header-areas";
import { NeedsList, PanelPageRows } from "./header-menu";
import { fill, type HeaderLabels, type NeedsYouState } from "./header-menu-state";
import { ItemCount } from "./live-badge";
import { NavIcon } from "./nav-link";

/**
 * The phone Overview's business areas (approved spec 2026-12-12-phone-overview-design.md and board
 * FINAL-phone-areas, owner 12/12/2026): the same 8 areas as the desktop header, as tiles in their
 * colours (4 × 2) with their "Needs you" count. A tile opens that area's sheet: "Open {area}
 * dashboard", its pages and the top "Needs you" item, loaded when the sheet first opens. Areas
 * come from the same menu model as the header, so a hidden area has no tile. Phones only.
 */
export function PhoneAreaTiles({
  areas,
  labels,
  load,
}: {
  areas: HeaderArea[];
  labels: HeaderLabels;
  load?: LoadNeedsYou;
}) {
  const [open, setOpen] = useState<HeaderAreaKey | null>(null);
  const needs = useNeedsYou(load);
  const sheetId = useId();
  const titleId = useId();
  const current = areas.find((a) => a.key === open);
  if (areas.length === 0) return null;
  return (
    <nav aria-label={labels.areasLabel} className="md:hidden print:hidden">
      <ul className="grid grid-cols-4 gap-2">
        {areas.map((area) => {
          const counted = area.pages.find(
            (p) => p.badge !== undefined || p.liveBadge !== undefined,
          );
          return (
            <li key={area.key} className="min-w-0">
              <button
                type="button"
                data-area-tile={area.key}
                aria-haspopup="dialog"
                aria-expanded={open === area.key}
                aria-controls={sheetId}
                title={labels.names[area.key]}
                onClick={() => {
                  needs.ensure(area.key);
                  setOpen(area.key);
                }}
                className={cn(
                  "header-area glass-rim relative flex min-h-[76px] w-full min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl bg-(--area-soft) px-1 py-2 text-center text-(--area-ink)",
                  `area-${area.key}`,
                )}
              >
                <span
                  aria-hidden
                  className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-(--area-dark) text-white"
                >
                  <NavIcon name={area.icon} className="size-5" />
                </span>
                <span className="block w-full truncate text-[12px] leading-tight font-bold">
                  {labels.short[area.key]}
                </span>
                {counted ? (
                  <ItemCount item={counted}>
                    {(n) => (
                      <>
                        {n ? <span className="sr-only"> ({n})</span> : null}
                        <CountPill count={n} className="absolute -top-1.5 -right-1" />
                      </>
                    )}
                  </ItemCount>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
      <BottomSheet
        id={sheetId}
        open={current !== undefined}
        onClose={() => setOpen(null)}
        labelledBy={titleId}
        className={current ? `header-area area-${current.key}` : undefined}
      >
        {current ? (
          <AreaSheetBody
            area={current}
            labels={labels}
            titleId={titleId}
            needsYou={needs.stateOf(current.key)}
            onRetry={() => needs.retry(current.key)}
            onClose={() => setOpen(null)}
          />
        ) : null}
      </BottomSheet>
    </nav>
  );
}

/** One area's sheet: its name, the dashboard button, its pages and the top "Needs you" item. */
export function AreaSheetBody({
  area,
  labels,
  titleId,
  needsYou,
  onRetry,
  onClose,
}: {
  area: HeaderArea;
  labels: HeaderLabels;
  titleId: string;
  needsYou: NeedsYouState;
  onRetry: () => void;
  onClose: () => void;
}) {
  const name = labels.names[area.key];
  const top: NeedsYouState =
    needsYou.status === "ready" ? { status: "ready", items: needsYou.items.slice(0, 1) } : needsYou;
  return (
    <div className="px-1">
      <div className="flex items-center gap-3 px-1 pb-3">
        <span
          aria-hidden
          className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-(--area-dark) text-white"
        >
          <NavIcon name={area.icon} className="size-5" />
        </span>
        <h2 id={titleId} className="min-w-0 flex-1 truncate text-lg font-extrabold">
          {name}
        </h2>
        <button
          type="button"
          aria-label={labels.close}
          onClick={onClose}
          className="glass-button text-foreground flex size-11 shrink-0 items-center justify-center rounded-full"
        >
          <X aria-hidden className="size-5" />
        </button>
      </div>
      <Link
        href={area.home.href}
        onClick={onClose}
        className="glass-tint flex min-h-12 items-center justify-center gap-2 rounded-2xl px-4 text-[15px] font-bold [--tint-text:var(--area-ink)] [--tint:var(--area)]"
      >
        {fill(labels.openDashboard, name)} <span aria-hidden>→</span>
      </Link>
      <h3 className="mt-4 px-2 text-xs font-bold tracking-wide text-(--area-ink) uppercase">
        {fill(labels.pagesOf, name)}
      </h3>
      <PanelPageRows
        newTab={labels.newTab}
        onNavigate={onClose}
        pages={area.pages.map((p) => ({
          href: p.href,
          label: p.label,
          line: labels.lines[p.icon],
          icon: p.icon,
          count: p,
          external: p.external,
        }))}
      />
      <section className="bg-surface-muted border-border mt-3 grid gap-2 rounded-2xl border p-3">
        <h3 className="text-xs font-bold tracking-wide text-(--area-ink) uppercase">
          {labels.needsYou}
        </h3>
        <NeedsList
          onNavigate={onClose}
          needs={{
            state: top,
            onRetry,
            labels: {
              loading: labels.loading,
              empty: labels.nothingNeedsYou,
              error: labels.loadError,
              retry: labels.retry,
            },
          }}
        />
      </section>
    </div>
  );
}
