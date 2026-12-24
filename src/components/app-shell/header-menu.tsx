"use client";

import {
  createContext,
  useContext,
  useEffect,
  useReducer,
  useRef,
  type Dispatch,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { CLOSED, menuReducer, type MenuEvent, type MenuState } from "./header-menu-state";

type MenuContext = { state: MenuState; dispatch: Dispatch<MenuEvent> };
const Menus = createContext<MenuContext | null>(null);

/**
 * Keeps one header dropdown open at a time across the menu row, and closes it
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
    /** Another menu is open, so this word is not underlined. */
    otherOpen: state.open !== null && state.open !== id,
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
