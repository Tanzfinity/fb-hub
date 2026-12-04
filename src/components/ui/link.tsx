"use client";

import NextLink from "next/link";
import { useState, type ComponentProps } from "react";

/**
 * `next/link` that prefetches only once the user shows intent (pointer over it,
 * touch or keyboard focus), not as soon as it scrolls into view.
 *
 * Workspace pages are dynamic and have a loading boundary, so every viewport
 * prefetch renders the workspace layout on the server (session, workspace and
 * properties queries) and is never cached in the browser. With a full sidebar
 * that was dozens of server renders per page view. Use this for links into
 * `/app`; public pages can keep `next/link`.
 */
export default function Link({
  prefetch,
  onMouseEnter,
  onTouchStart,
  onFocus,
  ...props
}: ComponentProps<typeof NextLink>) {
  const [intent, setIntent] = useState(false);
  return (
    <NextLink
      {...props}
      prefetch={prefetch === false || !intent ? false : (prefetch ?? null)}
      onMouseEnter={(e) => {
        setIntent(true);
        onMouseEnter?.(e);
      }}
      onTouchStart={(e) => {
        setIntent(true);
        onTouchStart?.(e);
      }}
      onFocus={(e) => {
        setIntent(true);
        onFocus?.(e);
      }}
    />
  );
}
