"use client";

import { ChevronDown, LayoutGrid } from "lucide-react";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";
import { CountPill } from "./count-pill";
import { menuButtonProps, panelId, useHeaderMenu } from "./header-menu";
import type { HeaderArea } from "./header-areas";
import type { HeaderLabels } from "./header-menu-state";
import { ItemCount } from "./live-badge";
import { ExternalNote, externalProps, NavIcon, type NavItem } from "./nav-link";
import type { NavModel } from "./nav-model";

const ID = "all-pages";

/**
 * All pages at the end of the area row (owner, 12/12/2026): every area's pages in the dropdown
 * design, areas not built yet as "Soon" rows (managers only, as the menu decides), and at the
 * foot Properties & departments, Settings & permissions and Help, each only when permitted.
 */
export function AllPagesMenu({
  model,
  areas,
  labels,
  initialOpen,
}: {
  model: Pick<NavModel, "entries" | "footer">;
  areas: HeaderArea[];
  labels: HeaderLabels;
  /** Tests only: render open. */
  initialOpen?: boolean;
}) {
  const { open, toggle, close } = useHeaderMenu(ID, initialOpen);
  const soon = model.entries.filter((e) => e.kind === "soon");
  return (
    <div data-header-menu-root={ID} className="relative ml-auto shrink-0">
      <button
        {...menuButtonProps(ID, open)}
        onClick={toggle}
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
          className={cn("size-3.5 opacity-70 transition-transform", open && "rotate-180")}
        />
      </button>
      {open ? (
        <div
          id={panelId(ID)}
          role="dialog"
          aria-label={labels.allPagesTitle}
          className="border-border bg-surface text-foreground absolute top-full right-0 z-40 mt-2 max-h-[calc(100dvh-var(--app-header-h)-1.5rem)] w-[min(64rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border p-4 text-left shadow-2xl"
        >
          <div className="grid gap-x-4 gap-y-5 md:grid-cols-2 xl:grid-cols-4">
            {areas.map((area) => (
              <section
                key={area.key}
                aria-labelledby={`all-pages-${area.key}`}
                className={cn("header-area min-w-0", `area-${area.key}`)}
              >
                <h2
                  id={`all-pages-${area.key}`}
                  className="flex items-center gap-2 px-2 text-xs font-bold tracking-wide text-(--area-ink) uppercase"
                >
                  <span aria-hidden className="size-2 rounded-full bg-(--area)" />
                  {labels.names[area.key]}
                </h2>
                <ul className="mt-1.5 grid gap-0.5">
                  {area.pages.map((p) => (
                    <li key={p.href}>
                      <PageRow item={p} newTab={labels.newTab} onNavigate={close} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {soon.length ? (
              <section aria-labelledby="all-pages-soon" className="min-w-0">
                <h2
                  id="all-pages-soon"
                  className="text-muted-foreground px-2 text-xs font-bold tracking-wide uppercase"
                >
                  {labels.soon}
                </h2>
                <ul className="mt-1.5 grid gap-0.5">
                  {soon.map((s) => (
                    <li
                      key={s.key}
                      data-soon={s.key}
                      className="text-muted-foreground flex min-h-11 items-center gap-3 px-2 py-1.5 text-sm"
                    >
                      <span
                        aria-hidden
                        className="bg-surface-muted flex size-8 shrink-0 items-center justify-center rounded-lg"
                      >
                        <NavIcon name={s.icon} className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1 font-semibold">{s.label}</span>
                      <span className="border-border shrink-0 rounded-md border px-1.5 py-0.5 text-xs font-semibold">
                        {labels.soon}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
          {model.footer.length ? (
            <div data-all-pages-footer className="border-border mt-4 border-t pt-3">
              <h2 className="text-muted-foreground px-2 text-xs font-bold tracking-wide uppercase">
                {labels.businessLinks}
              </h2>
              <ul className="mt-1.5 flex flex-wrap gap-1">
                {model.footer.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={close}
                      {...externalProps(item)}
                      className="hover:bg-surface-muted flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold"
                    >
                      <NavIcon name={item.icon} className="text-muted-foreground size-4" />
                      {item.label}
                      <ExternalNote item={item} newTab={labels.newTab} />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function PageRow({
  item,
  newTab,
  onNavigate,
}: {
  item: NavItem;
  newTab: string;
  onNavigate: () => void;
}) {
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      {...externalProps(item)}
      className="flex min-h-11 items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-(--area-soft)"
    >
      <span
        aria-hidden
        className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-(--area-soft) text-(--area-ink)"
      >
        <NavIcon name={item.icon} className="size-4" />
      </span>
      <span className="text-foreground min-w-0 flex-1 text-sm leading-tight font-bold">
        {item.label}
        <ItemCount item={item}>
          {(n) => (n ? <span className="sr-only"> ({n})</span> : null)}
        </ItemCount>
        <ExternalNote item={item} newTab={newTab} />
      </span>
      <ItemCount item={item}>{(n) => <CountPill count={n} />}</ItemCount>
    </Link>
  );
}
