"use client";

import { useSyncExternalStore } from "react";
import type { MenuKey } from "./menu-map";

/**
 * Which part of the phone's menu is open. It lives in the address after "#" ("#menu", then
 * "#menu-fnb"), so the phone's own Back button closes it, and coming back from a page opens the
 * list the person left. `history.state.phoneMenu` counts the steps the menu added, so closing it
 * goes back exactly that far and leaves nothing behind.
 */
export type MenuView = MenuKey | "settings" | "tiles";

const KEYS: Record<MenuKey | "settings", true> = {
  operations: true,
  fnb: true,
  events: true,
  rooms: true,
  spa: true,
  people: true,
  finance: true,
  safety: true,
  reports: true,
  settings: true,
};

export function viewOf(hash: string): MenuView | null {
  if (hash === "#menu") return "tiles";
  const key = hash.startsWith("#menu-") ? hash.slice(6) : "";
  return Object.hasOwn(KEYS, key) ? (key as MenuView) : null;
}
export const hashOf = (view: MenuView) => (view === "tiles" ? "#menu" : `#menu-${view}`);

const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());
function subscribe(l: () => void) {
  listeners.add(l);
  window.addEventListener("popstate", l);
  window.addEventListener("hashchange", l);
  return () => {
    listeners.delete(l);
    window.removeEventListener("popstate", l);
    window.removeEventListener("hashchange", l);
  };
}

/** The open part of the menu, or null. Closed on the server and until JavaScript runs. */
export function usePhoneMenu(): MenuView | null {
  return viewOf(
    useSyncExternalStore(
      subscribe,
      () => window.location.hash,
      () => "",
    ),
  );
}

const steps = (): number => Number(window.history.state?.phoneMenu) || 0;
const here = () => window.location.pathname + window.location.search;

export function openPhoneMenu(view: MenuView): void {
  window.history.pushState({ phoneMenu: steps() + 1 }, "", here() + hashOf(view));
  tell();
}

/** One step back: from a list to the tiles or the page it was opened from. */
export function backInPhoneMenu(): void {
  if (steps()) window.history.back();
  else closeHere();
}

/** Closes the menu wherever it is, and leaves the page as it was. */
export function closePhoneMenu(): void {
  const n = steps();
  if (n) window.history.go(-n);
  else closeHere();
}

/** The Menu tab: the tiles, or closed when the tiles are already open. */
export function toggleMenuTab(view: MenuView | null): void {
  if (view === null) openPhoneMenu("tiles");
  else if (view === "tiles") closePhoneMenu();
  else if (steps() > 1) window.history.back();
  else {
    // Opened from a tile on Home: the tiles take the list's place.
    window.history.replaceState({ phoneMenu: steps() }, "", here() + hashOf("tiles"));
    tell();
  }
}

/** The address was opened with the menu in it (a reload, a saved link): there is nothing to go back to. */
function closeHere() {
  window.history.replaceState(null, "", here());
  tell();
}
