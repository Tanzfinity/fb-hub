"use client";

import { useEffect, useRef } from "react";

/**
 * Tells the website that shows this screen how tall it is, so there is no second scroll bar.
 * Only the height is sent, and only to the site that framed it: `site` comes from spa.js, and
 * the browser delivers the message only if that really is the page's address.
 */
export function FrameHeight({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (window.parent === window || !box.current) return;
    let site: string;
    try {
      const given = new URLSearchParams(window.location.search).get("site");
      site = new URL(given ?? document.referrer).origin;
    } catch {
      return;
    }
    const el = box.current;
    const tell = () =>
      window.parent.postMessage(
        { type: "taventra-spa-height", height: Math.ceil(el.getBoundingClientRect().height) },
        site,
      );
    const watch = new ResizeObserver(tell);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return <div ref={box}>{children}</div>;
}
