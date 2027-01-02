"use client";

import { useEffect } from "react";

/**
 * Whether a click on a link leaves the unsaved work on the page. Links inside the app don't reload the page, so the browser's own
 * "Leave page?" never comes up for them. `same` says whether an address on this page keeps the work (a sort order, for example).
 */
export function leaves(
  e: Pick<MouseEvent, "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">,
  link: { href: string; target: string; download: boolean },
  here: string,
  same: (to: URL) => boolean = () => false,
) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  if (link.download || (link.target && link.target !== "_self")) return false;
  const from = new URL(here);
  const to = new URL(link.href, here);
  // Another site or a mailto: is a real departure or none at all, and the browser deals with it.
  if (to.origin !== from.origin) return false;
  if (to.pathname !== from.pathname) return true;
  if (to.search === from.search) return false;
  return !same(to);
}

/** Asks before unsaved work is lost: by closing or reloading the page, and by a link inside the app. */
export function useLeaveGuard(dirty: boolean, question: string, same?: (to: URL) => boolean) {
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    // Before React hears of the click, so that "Cancel" stays on the page.
    const onClick = (e: MouseEvent) => {
      const a = e.target instanceof Element ? e.target.closest("a") : null;
      if (!a?.getAttribute("href") || e.defaultPrevented) return;
      const link = { href: a.href, target: a.target, download: a.hasAttribute("download") };
      if (!leaves(e, link, window.location.href, same) || window.confirm(question)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty, question, same]);
}
