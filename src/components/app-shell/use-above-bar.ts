"use client";

import { useLayoutEffect, type RefObject } from "react";
import { placePanel } from "./panel-place";

/**
 * Keeps an open panel between the phone's header and a fixed bar (`above`, a selector: the bottom
 * bar), also as the page scrolls or the window resizes: it opens above its button where there is
 * more room, and scrolls inside, so no item is ever hidden.
 */
export function useAboveBar(
  open: boolean,
  above: string | undefined,
  panel: RefObject<HTMLElement | null>,
) {
  useLayoutEffect(() => {
    const el = panel.current;
    if (!open || !above || !el) return;
    const fit = () => {
      const anchor = el.offsetParent?.getBoundingClientRect();
      if (!anchor) return;
      const bar = document.querySelector(above)?.getBoundingClientRect();
      const header = document.querySelector("[data-phone-header]")?.getBoundingClientRect();
      const { up, max } = placePanel({
        from: Math.max(0, header?.bottom ?? 0),
        to: bar && bar.height > 0 ? bar.top : window.innerHeight,
        anchorTop: anchor.top,
        anchorBottom: anchor.bottom,
        // With its edges, which the inside's height leaves out.
        height: el.scrollHeight + el.offsetHeight - el.clientHeight,
      });
      el.style.setProperty("max-height", `${max}px`);
      el.toggleAttribute("data-up", up);
    };
    fit();
    window.addEventListener("scroll", fit, { passive: true });
    window.addEventListener("resize", fit);
    return () => {
      window.removeEventListener("scroll", fit);
      window.removeEventListener("resize", fit);
      el.style.removeProperty("max-height");
      el.removeAttribute("data-up");
    };
  }, [open, above, panel]);
}
