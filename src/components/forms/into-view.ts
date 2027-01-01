/** What the phone header and the floating bar at the bottom can cover, in pixels. */
const TOP = 72;
const BOTTOM = 104;

type Shown = Pick<HTMLElement, "getBoundingClientRect" | "scrollIntoView" | "focus">;

/**
 * Shows a message that has just appeared. When it is off screen (the button of a long form is far
 * below it) it is scrolled into view and takes the focus, so the next Tab starts in the form under
 * it. When it can be seen already, nothing moves.
 */
export function bringIntoView(el: Shown, windowHeight: number) {
  const { top, bottom } = el.getBoundingClientRect();
  if (top >= TOP && bottom <= windowHeight - BOTTOM) return;
  el.scrollIntoView({ block: "center" });
  el.focus({ preventScroll: true });
}
