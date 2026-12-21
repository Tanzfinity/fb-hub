"use client";

import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  type Dispatch,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";
import { CountPill } from "./count-pill";
import { ItemCount } from "./live-badge";
import { ExternalNote, externalProps, NavIcon, type NavItem } from "./nav-link";
import {
  CLOSED,
  menuReducer,
  type MenuEvent,
  type MenuState,
  type NeedsYouState,
} from "./header-menu-state";
import { placePanel } from "./panel-position";

type MenuContext = { state: MenuState; dispatch: Dispatch<MenuEvent> };
const Menus = createContext<MenuContext | null>(null);

/**
 * Keeps one header dropdown open at a time across the top row and the area row, and closes it
 * on Esc (focus back to its button), on a click outside it and when the page changes.
 */
export function HeaderMenuProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(menuReducer, CLOSED);
  return (
    <Menus.Provider value={{ state, dispatch }}>
      <MenuEffects state={state} dispatch={dispatch} />
      {children}
    </Menus.Provider>
  );
}

function MenuEffects({ state, dispatch }: MenuContext) {
  const pathname = usePathname();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    dispatch({ type: "navigated" });
  }, [pathname, dispatch]);

  useEffect(() => {
    if (!state.open) return;
    const id = state.open;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dispatch({ type: "escape" });
    };
    const onPointer = (e: PointerEvent) => {
      const root = document.querySelector(`[data-header-menu-root="${CSS.escape(id)}"]`);
      if (root && e.target instanceof Node && !root.contains(e.target))
        dispatch({ type: "outside" });
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [state.open, dispatch]);

  useEffect(() => {
    if (!state.returnFocusTo) return;
    document
      .querySelector<HTMLElement>(`[data-menu-button="${CSS.escape(state.returnFocusTo)}"]`)
      ?.focus();
  }, [state.returnFocusTo]);
  return null;
}

/** Open state and toggle for one dropdown; works alone (tests) when there is no provider. */
export function useHeaderMenu(id: string, initialOpen?: boolean) {
  const shared = useContext(Menus);
  const [local, localDispatch] = useReducer(
    menuReducer,
    initialOpen ? { open: id, returnFocusTo: null } : CLOSED,
  );
  const { state, dispatch } = shared ?? { state: local, dispatch: localDispatch };
  return {
    open: state.open === id,
    toggle: () => dispatch({ type: "toggle", id }),
    close: () => dispatch({ type: "navigated" }),
  };
}

export const panelId = (id: string) => `header-menu-${id}`;

/** Props a dropdown's button needs: its state for screen readers and the panel it controls. */
export function menuButtonProps(id: string, open: boolean) {
  return {
    type: "button" as const,
    "data-menu-button": id,
    "aria-expanded": open,
    "aria-controls": panelId(id),
  };
}

/** The "Needs you" side of a dropdown: its state, words, retry and the dashboard button. */
export type PanelNeeds = {
  title: string;
  state: NeedsYouState;
  labels: { loading: string; empty: string; error: string; retry: string };
  onRetry: () => void;
  action: { href: string; label: string };
};

export type PanelPage = {
  href: string;
  label: string;
  line?: string;
  icon: NavItem["icon"];
  /** The menu entry whose count the row shows (live Approvals count included). */
  count?: NavItem;
  external?: boolean;
};

/**
 * The two-pane dropdown from the approved boards (owner, 12/12/2026): the area's pages (icon tile,
 * bold name, grey line, red count) and, beside them, "Needs you" cards with the dashboard button.
 */
export function MenuPanel({
  id,
  label,
  colour,
  heading,
  pages,
  footer,
  needs,
  align = "left",
  newTab,
  onNavigate,
}: {
  id: string;
  label: string;
  /** `area-<key>` class giving the area's colours. */
  colour: string;
  heading: string;
  pages: PanelPage[];
  footer?: ReactNode;
  needs?: PanelNeeds;
  align?: "left" | "right";
  newTab?: string;
  onNavigate?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Opens under the card that was pressed (its menu root), held inside the row and the screen.
  // Without measurements (server render) it falls back to the row's left or right edge.
  useLayoutEffect(() => {
    const panel = ref.current;
    const trigger = panel?.parentElement;
    const row = panel?.offsetParent;
    if (!panel || !trigger || !row) return;
    const place = () => {
      const t = trigger.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      const { left, top } = placePanel({
        trigger: t,
        container: r,
        panelWidth: panel.offsetWidth,
        viewportWidth: document.documentElement.clientWidth,
        gap: 0, // mt-2 gives the gap
      });
      panel.style.left = `${left}px`;
      panel.style.right = "auto";
      panel.style.top = `${top}px`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, []);
  return (
    <div
      ref={ref}
      id={panelId(id)}
      role="dialog"
      aria-label={label}
      className={cn(
        "header-area shadow-card bg-surface text-foreground absolute top-full z-40 mt-2 flex w-[min(46rem,100%)] overflow-hidden rounded-2xl border border-(--card-edge) text-left",
        colour,
        align === "right" ? "right-0" : "left-0",
      )}
    >
      <div className="min-w-0 flex-1 p-4">
        <p className="px-2 text-xs font-bold tracking-wide text-(--area-ink) uppercase">
          {heading}
        </p>
        <PanelPageRows pages={pages} newTab={newTab} onNavigate={onNavigate} />
        {footer}
      </div>
      {needs ? (
        <div className="border-border bg-surface-muted flex w-72 shrink-0 flex-col gap-2 border-l p-4">
          <p className="text-xs font-bold tracking-wide text-(--area-ink) uppercase">
            {needs.title}
          </p>
          <NeedsList needs={needs} onNavigate={onNavigate} />
          <Link
            href={needs.action.href}
            onClick={onNavigate}
            className="mt-auto flex min-h-11 items-center justify-center rounded-xl bg-(--area-dark) px-3 text-sm font-bold text-white"
          >
            {needs.action.label} <span aria-hidden>→</span>
          </Link>
        </div>
      ) : null}
    </div>
  );
}

/** An area's pages as rows: icon tile, bold name, grey line and live count (dropdowns, sheets). */
export function PanelPageRows({
  pages,
  newTab,
  onNavigate,
}: {
  pages: PanelPage[];
  newTab?: string;
  onNavigate?: () => void;
}) {
  return (
    <ul className="mt-2 grid gap-0.5">
      {pages.map((p) => (
        <li key={p.href}>
          <Link
            href={p.href}
            onClick={onNavigate}
            {...externalProps({
              href: p.href,
              label: p.label,
              icon: p.icon,
              external: p.external,
            })}
            className="flex min-h-11 items-center gap-3 rounded-xl px-2 py-2 hover:bg-(--area-soft)"
          >
            <span
              aria-hidden
              className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-(--area-soft) text-(--area-ink)"
            >
              <NavIcon name={p.icon} className="size-4.5" />
            </span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="text-foreground block font-bold">
                {p.label}
                {p.count ? (
                  <ItemCount item={p.count}>
                    {(n) => (n ? <span className="sr-only"> ({n})</span> : null)}
                  </ItemCount>
                ) : null}
                <ExternalNote
                  item={{ href: p.href, label: p.label, icon: p.icon, external: p.external }}
                  newTab={newTab}
                />
              </span>
              {p.line ? (
                <span className="text-muted-foreground mt-0.5 block text-sm">{p.line}</span>
              ) : null}
            </span>
            {p.count ? (
              <ItemCount item={p.count}>{(n) => <CountPill count={n} />}</ItemCount>
            ) : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function NeedsList({
  needs,
  onNavigate,
}: {
  needs: Pick<PanelNeeds, "state" | "labels" | "onRetry">;
  onNavigate?: () => void;
}) {
  const { state, labels } = needs;
  if (state.status === "loading")
    return (
      <p className="text-muted-foreground text-sm" aria-live="polite">
        {labels.loading}
      </p>
    );
  if (state.status === "error")
    return (
      <p className="text-muted-foreground text-sm" aria-live="polite">
        {labels.error}{" "}
        <button
          type="button"
          onClick={needs.onRetry}
          className="text-foreground min-h-11 font-semibold underline underline-offset-2"
        >
          {labels.retry}
        </button>
      </p>
    );
  if (state.items.length === 0)
    return <p className="text-muted-foreground text-sm">{labels.empty}</p>;
  return (
    <ul className="grid gap-2">
      {state.items.map((item) => (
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
