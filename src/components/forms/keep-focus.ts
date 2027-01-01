/**
 * Where the focus goes when the button that had it is gone from the page, for example the row of
 * a leave request once it is approved: the closest part around it that is still there. Without
 * this it falls back to the top of the page for a keyboard or a screen reader.
 */
export function stillThere<T extends { isConnected: boolean }>(around: T[], body: T): T | null {
  return around.find((el) => el.isConnected && el !== body) ?? null;
}

/** Everything around an element, closest first. */
function partsAround(el: Element): HTMLElement[] {
  const parts: HTMLElement[] = [];
  for (let p = el.parentElement; p; p = p.parentElement) parts.push(p);
  return parts;
}

/**
 * Call it before the page changes. For a few seconds it watches whether the focused button goes,
 * and then moves the focus once. It never takes the focus from anything a person went to.
 */
export function keepFocusNear() {
  const from = document.activeElement;
  if (!from || from === document.body) return;
  const around = partsAround(from);
  const until = Date.now() + 5_000;
  const look = () => {
    const now = document.activeElement;
    if (now && now !== document.body && now !== from) return;
    if (from.isConnected) {
      if (Date.now() < until) window.setTimeout(look, 100);
      return;
    }
    const part = stillThere(around, document.body);
    if (!part) return;
    if (!part.hasAttribute("tabindex")) {
      part.tabIndex = -1;
      part.addEventListener("blur", () => part.removeAttribute("tabindex"), { once: true });
    }
    part.focus({ preventScroll: true });
  };
  window.setTimeout(look, 100);
}
