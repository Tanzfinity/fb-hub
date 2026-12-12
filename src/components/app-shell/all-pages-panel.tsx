"use client";

import { useCallback, useId, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowRight, ChevronDown, LayoutGrid, Search } from "lucide-react";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";
import { CountPill } from "./count-pill";
import { menuButtonProps, panelId, useHeaderMenu } from "./header-menu";
import type { HeaderArea, HeaderAreaKey } from "./header-areas";
import { fill, type HeaderLabels, type NeedsYouItem } from "./header-menu-state";
import { ItemCount } from "./live-badge";
import { ExternalNote, externalProps, NavIcon, type NavItem } from "./nav-link";
import type { NavModel } from "./nav-model";

const ID = "all-pages";
/** "Needs you" cards per area card (the approved board shows one or two). */
const NEEDS_PER_CARD = 2;

export type AllNeedsState =
  | { status: "loading" }
  | { status: "error" }
  | {
      status: "ready";
      total: number;
      urgent: number;
      areas: Partial<Record<HeaderAreaKey | "regulatory", NeedsYouItem[]>>;
    };

export type LoadAllNeeds = () => Promise<
  | {
      ok: true;
      total: number;
      urgent: number;
      areas: Partial<Record<HeaderAreaKey | "regulatory", NeedsYouItem[]>>;
    }
  | { ok: false }
>;

/** The areas whose pages match what was typed (name or grey line); all of them when it is empty. */
export function filterAreas(
  areas: HeaderArea[],
  query: string,
  lines: Record<string, string>,
): HeaderArea[] {
  const q = query.trim().toLowerCase();
  if (!q) return areas;
  return areas
    .map((a) => ({
      ...a,
      pages: a.pages.filter((p) => `${p.label} ${lines[p.icon] ?? ""}`.toLowerCase().includes(q)),
    }))
    .filter((a) => a.pages.length > 0);
}

/** Reads every area's "Needs you" once, the first time All pages opens on a page. */
function useAllNeeds(load?: LoadAllNeeds, initial?: AllNeedsState) {
  const [state, setState] = useState<AllNeedsState | null>(initial ?? null);
  const pathname = usePathname();
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setState(initial ?? null);
  }
  const fetchAll = useCallback(() => {
    if (!load) return;
    setState({ status: "loading" });
    load()
      .then((r) =>
        setState(
          r.ok
            ? { status: "ready", total: r.total, urgent: r.urgent, areas: r.areas }
            : { status: "error" },
        ),
      )
      .catch(() => setState({ status: "error" }));
  }, [load]);
  const current: AllNeedsState =
    state ?? (load ? { status: "loading" } : { status: "ready", total: 0, urgent: 0, areas: {} });
  return { state: current, ensure: () => (state ? undefined : fetchAll()), retry: fetchAll };
}

/**
 * All pages at the end of the area row (approved board, owner 12/12/2026): a full-width panel
 * with a page search and how many things need you, one card per area in its colour (pages with
 * their grey line and counts, a Dashboard link, and that area's "Needs you"), areas not built yet
 * as "Soon" (managers only, as the menu decides), and at the foot Properties & departments,
 * Settings & permissions and Help, each only when permitted.
 */
export function AllPagesMenu({
  model,
  areas,
  labels,
  loadAll,
  initialOpen,
  initialNeeds,
}: {
  model: Pick<NavModel, "entries" | "footer">;
  areas: HeaderArea[];
  labels: HeaderLabels;
  loadAll?: LoadAllNeeds;
  /** Tests only: render open. */
  initialOpen?: boolean;
  /** Tests only: "Needs you" as already loaded. */
  initialNeeds?: AllNeedsState;
}) {
  const { open, toggle, close } = useHeaderMenu(ID, initialOpen);
  const needs = useAllNeeds(loadAll, initialNeeds);
  const [query, setQuery] = useState("");
  const searchId = useId();
  const soon = model.entries.filter((e) => e.kind === "soon");
  const shown = filterAreas(areas, query, labels.lines);
  const summary =
    needs.state.status === "ready" && needs.state.total > 0
      ? (needs.state.total === 1
          ? labels.needsSummaryOne
          : labels.needsSummaryMany.replace("{count}", String(needs.state.total))) +
        (needs.state.urgent > 0
          ? labels.urgentPart.replace("{urgent}", String(needs.state.urgent))
          : "")
      : null;
  return (
    <div data-header-menu-root={ID} className="ml-auto shrink-0">
      <button
        {...menuButtonProps(ID, open)}
        onClick={() => {
          if (!open) needs.ensure();
          toggle();
        }}
        title={labels.allPages}
        className={cn(
          "border-border text-foreground hover:bg-surface-muted flex h-11 items-center gap-2 rounded-xl border border-dashed px-3 text-sm font-bold",
          open ? "bg-surface-muted" : "bg-surface",
        )}
      >
        <LayoutGrid className="size-4" aria-hidden />
        <span className="max-xl:sr-only">{labels.allPages}</span>
        <ChevronDown
          aria-hidden
          className={cn(
            "size-3.5 opacity-70 transition-transform max-[1439px]:hidden",
            open && "rotate-180",
          )}
        />
      </button>
      {open ? (
        <div
          id={panelId(ID)}
          role="dialog"
          aria-label={labels.allPagesTitle}
          className="border-border bg-surface-muted text-foreground absolute inset-x-4 top-full z-40 mt-2 max-h-[calc(100dvh-var(--app-header-h)-1rem)] overflow-y-auto rounded-3xl border text-left shadow-2xl sm:inset-x-8"
        >
          <div className="flex flex-wrap items-center gap-3 p-4 pb-3">
            <h2 className="text-lg font-extrabold">{labels.allPagesTitle}</h2>
            <label htmlFor={searchId} className="sr-only">
              {labels.findPage}
            </label>
            <div className="relative min-w-48 flex-1">
              <Search
                aria-hidden
                className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
              />
              <input
                id={searchId}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={labels.findPagePlaceholder}
                autoComplete="off"
                className="border-border bg-surface placeholder:text-muted-foreground h-11 w-full rounded-xl border pr-3 pl-9 text-sm"
              />
            </div>
            {summary ? (
              <p className="border-danger/28 bg-danger-tint text-danger rounded-full border px-3 py-1.5 text-sm font-bold">
                {summary}
              </p>
            ) : null}
          </div>
          <div className="grid gap-3 px-4 md:grid-cols-2 xl:grid-cols-4">
            {shown.map((area) => (
              <AreaCard
                key={area.key}
                area={area}
                labels={labels}
                needs={needs.state}
                onRetry={needs.retry}
                onNavigate={close}
              />
            ))}
          </div>
          {shown.length === 0 ? (
            <p className="text-muted-foreground px-4 py-6 text-sm" aria-live="polite">
              {labels.noMatches}
            </p>
          ) : null}
          <div
            data-all-pages-footer
            className="border-border bg-surface mt-4 flex flex-wrap items-center gap-2 border-t px-4 py-3"
          >
            <h2 className="text-muted-foreground mr-2 text-xs font-bold tracking-wide uppercase">
              {labels.businessLinks}
            </h2>
            <ul className="flex flex-wrap gap-2">
              {model.footer.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={close}
                    {...externalProps(item)}
                    className="border-border bg-surface hover:bg-surface-muted flex min-h-11 items-center gap-2 rounded-xl border px-4 text-sm font-bold"
                  >
                    <NavIcon name={item.icon} className="text-primary size-4" />
                    {item.label}
                    <ExternalNote item={item} newTab={labels.newTab} />
                  </Link>
                </li>
              ))}
            </ul>
            {soon.length ? (
              <ul className="ml-auto flex flex-wrap gap-2">
                {soon.map((s) => (
                  <li
                    key={s.key}
                    data-soon={s.key}
                    className="text-muted-foreground flex min-h-11 items-center gap-2 px-2 text-sm"
                  >
                    <NavIcon name={s.icon} className="size-4" />
                    <span className="font-semibold">{s.label}</span>
                    <span className="border-border rounded-md border px-1.5 py-0.5 text-xs font-semibold">
                      {labels.soon}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function AreaCard({
  area,
  labels,
  needs,
  onRetry,
  onNavigate,
}: {
  area: HeaderArea;
  labels: HeaderLabels;
  needs: AllNeedsState;
  onRetry: () => void;
  onNavigate: () => void;
}) {
  const name = labels.names[area.key];
  const headingId = `all-pages-${area.key}`;
  return (
    <section
      data-area-card={area.key}
      aria-labelledby={headingId}
      className={cn(
        "header-area border-border bg-surface flex min-w-0 flex-col overflow-hidden rounded-2xl border border-t-4 border-t-(--area)",
        `area-${area.key}`,
      )}
    >
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <h2
            id={headingId}
            className="text-xs font-bold tracking-wide text-(--area-ink) uppercase"
          >
            {fill(labels.pagesOf, name)}
          </h2>
          <Link
            href={area.home.href}
            onClick={onNavigate}
            aria-label={fill(labels.openDashboard, name)}
            className="flex shrink-0 items-center gap-1 text-xs font-bold text-(--area-ink) underline underline-offset-2"
          >
            {labels.dashboard}
            <ArrowRight aria-hidden className="size-3.5" />
          </Link>
        </div>
        <ul className="mt-2 grid gap-0.5">
          {area.pages.map((p) => (
            <li key={p.href}>
              <PageRow
                item={p}
                line={labels.lines[p.icon]}
                newTab={labels.newTab}
                onNavigate={onNavigate}
              />
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-auto bg-(--area-soft) p-3">
        <h3 className="px-1 text-xs font-bold tracking-wide text-(--area-ink) uppercase">
          {labels.needsYou}
        </h3>
        <CardNeeds
          area={area.key}
          labels={labels}
          needs={needs}
          onRetry={onRetry}
          onNavigate={onNavigate}
        />
      </div>
    </section>
  );
}

function CardNeeds({
  area,
  labels,
  needs,
  onRetry,
  onNavigate,
}: {
  area: HeaderAreaKey;
  labels: HeaderLabels;
  needs: AllNeedsState;
  onRetry: () => void;
  onNavigate: () => void;
}) {
  if (needs.status === "loading")
    return <p className="text-muted-foreground mt-2 px-1 text-sm">{labels.loading}</p>;
  if (needs.status === "error")
    return (
      <p className="text-muted-foreground mt-2 px-1 text-sm">
        {labels.loadError}{" "}
        <button
          type="button"
          onClick={onRetry}
          className="text-foreground min-h-11 font-semibold underline underline-offset-2"
        >
          {labels.retry}
        </button>
      </p>
    );
  const items = (needs.areas[area] ?? []).slice(0, NEEDS_PER_CARD);
  if (!items.length)
    return <p className="text-muted-foreground mt-2 px-1 text-sm">{labels.nothingNeedsYou}</p>;
  return (
    <ul className="mt-2 grid gap-2">
      {items.map((item) => (
        <li key={item.href + item.title}>
          <Link
            href={item.href}
            onClick={onNavigate}
            className="border-border bg-surface block rounded-xl border px-3 py-2 hover:border-(--area)"
          >
            <span className="text-foreground block text-sm font-bold">{item.title}</span>
            <span
              className={cn(
                "mt-0.5 block text-xs",
                item.urgent ? "text-danger font-semibold" : "text-muted-foreground",
              )}
            >
              {item.detail}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function PageRow({
  item,
  line,
  newTab,
  onNavigate,
}: {
  item: NavItem;
  line?: string;
  newTab: string;
  onNavigate: () => void;
}) {
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      {...externalProps(item)}
      className="flex min-h-11 items-center gap-3 rounded-xl px-1.5 py-1.5 hover:bg-(--area-soft)"
    >
      <span
        aria-hidden
        className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-(--area-soft) text-(--area-ink)"
      >
        <NavIcon name={item.icon} className="size-4" />
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="text-foreground flex items-center gap-1.5 font-bold">
          {item.label}
          <ItemCount item={item}>
            {(n) => (
              <>
                {n ? <span className="sr-only"> ({n})</span> : null}
                <CountPill count={n} />
              </>
            )}
          </ItemCount>
          <ExternalNote item={item} newTab={newTab} />
        </span>
        {line ? <span className="text-muted-foreground mt-0.5 block text-sm">{line}</span> : null}
      </span>
    </Link>
  );
}
