import type { NavItem } from "./nav-link";

/** Plain values the shell's server and client files share (a value exported from a client file is only a reference on the server). */

/**
 * The phone account menu's panel scrolls inside: `AccountMenu above="[data-bottom-bar]"` caps
 * its height to end above the bottom bar wherever the header sits (the demo banner can push it
 * down), and this CSS cap covers the first paint. The header also stacks above the bar. The button
 * is on the left on Home, on the right on the staff's other pages.
 */
export const PHONE_MENU_PANEL =
  "max-h-[calc(100dvh-10rem-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain group-data-home/phone:right-auto group-data-home/phone:left-0";

/** How a page outside the workspace opens. */
export const externalProps = (item: NavItem) =>
  item.external ? { target: "_blank", rel: "noopener" } : undefined;
