"use client";

import { useLayoutEffect, type RefObject } from "react";

/**
 * Keeps an open panel clear of a fixed bar (`above`, a selector: the phone's bottom bar), also as
 * the page scrolls or the window resizes: its height is capped to end 8 px above it and it scrolls
 * inside, so no item is ever hidden.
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
      const bar = document.querySelector(above)?.getBoundingClientRect();
      const limit = bar && bar.height > 0 ? bar.top : window.innerHeight;
      el.style.setProperty(
        "max-height",
        `${Math.max(120, limit - el.getBoundingClientRect().top - 8)}px`,
      );
    };
    fit();
    window.addEventListener("scroll", fit, { passive: true });
    window.addEventListener("resize", fit);
    return () => {
      window.removeEventListener("scroll", fit);
      window.removeEventListener("resize", fit);
      el.style.removeProperty("max-height");
    };
  }, [open, above, panel]);
}
