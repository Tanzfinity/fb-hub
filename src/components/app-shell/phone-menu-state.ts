"use client";

import { useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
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
  // A link to the same page with another question ("?…") changes the address without an event.
  useSearchParams();
  return viewOf(
    useSyncExternalStore(
      subscribe,
      () => window.location.hash,
      () => "",
    ),
  );
}

const here = () => window.location.pathname + window.location.search;

/** The steps as this page counted them: a change of property replaces `history.state`. */
let counted = 0;
const steps = (): number =>
  viewOf(window.location.hash) ? Number(window.history.state?.phoneMenu) || counted : 0;

/** The browser goes back a moment after it is asked; until then a second closing tap would go further. */
let going = false;
function goBack(n: number) {
  going = true;
  const arrived = () => {
    going = false;
    counted = Number(window.history.state?.phoneMenu) || 0;
    clearTimeout(giveUp);
    window.removeEventListener("popstate", arrived);
  };
  const giveUp = setTimeout(arrived, 1000);
  window.addEventListener("popstate", arrived);
  window.history.go(-n);
}

export function openPhoneMenu(view: MenuView): void {
  if (going) return;
  counted = steps() + 1;
  window.history.pushState({ phoneMenu: counted }, "", here() + hashOf(view));
  tell();
}

/** One step back: from a list to the tiles or the page it was opened from. */
export function backInPhoneMenu(): void {
  if (going) return;
  if (steps()) goBack(1);
  else closeHere();
}

/** Closes the menu wherever it is, and leaves the page as it was. */
export function closePhoneMenu(): void {
  if (going) return;
  const n = steps();
  if (n) goBack(n);
  else closeHere();
}

/** The Menu tab: the tiles, or closed when the tiles are already open. */
export function toggleMenuTab(view: MenuView | null): void {
  if (going) return;
  if (view === null) openPhoneMenu("tiles");
  else if (view === "tiles") closePhoneMenu();
  else if (steps() > 1) goBack(1);
  else {
    // Opened from a tile on Home: the tiles take the list's place.
    window.history.replaceState({ phoneMenu: steps() }, "", here() + hashOf("tiles"));
    tell();
  }
}

/** The address was opened with the menu in it (a reload, a saved link): there is nothing to go back to. */
function closeHere() {
  counted = 0;
  window.history.replaceState(null, "", here());
  tell();
}

/** Whether a link leads to the page the menu covers: then the menu only has to close. */
export function leadsHere(link: { href: string; target: string }): boolean {
  const to = new URL(link.href);
  return !link.target && to.origin === window.location.origin && to.pathname + to.search === here();
}

type Tap = { timeStamp: number; clientX: number; clientY: number; detail: number };
let lastTap = { at: -Infinity, x: 0, y: 0, hash: "" };
/**
 * The second half of a double tap, when the first half opened or closed a part of the menu: it
 * would choose whatever has come to lie under the finger. Ask once for every tap, before it acts.
 */
export function isSecondTap(e: Tap): boolean {
  const last = lastTap;
  const hash = window.location.hash;
  const second =
    e.detail > 0 &&
    e.timeStamp - last.at < 400 &&
    Math.hypot(e.clientX - last.x, e.clientY - last.y) < 30 &&
    last.hash !== hash;
  // A blocked tap keeps the first one's place, so a third quick tap is blocked as well.
  lastTap = { at: e.timeStamp, x: e.clientX, y: e.clientY, hash: second ? last.hash : hash };
  return second;
}

/** Held keys that open a link elsewhere (a new tab or window). */
export const opensElsewhere = (e: React.MouseEvent): boolean =>
  e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;

/** On what holds the menu's links and tabs: a link to this very page closes the menu. */
export function closeForThisPage(e: React.MouseEvent): void {
  const link = (e.target as Element).closest("a");
  if (!link || link.closest("[data-opens-menu]") || opensElsewhere(e) || !leadsHere(link)) return;
  e.preventDefault();
  closePhoneMenu();
}
