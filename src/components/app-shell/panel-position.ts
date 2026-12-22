/** A box's edges in viewport pixels (from `getBoundingClientRect()`). */
type Edges = { left: number; right: number };

/**
 * Where a header dropdown sits inside its positioned row (owner, 21/12/2026: each dropdown opens
 * under the menu that was pressed). It starts 8 px below the pressed card, left edges aligned; if
 * that would run past the row or the screen, its right edge lines up with the card's; if neither
 * fits, it is held inside the row. Returns `left`/`top` relative to the row's top-left corner.
 */
export function placePanel({
  trigger,
  container,
  panelWidth,
  viewportWidth,
  gap = 8,
}: {
  trigger: Edges & { bottom: number };
  container: Edges & { top: number };
  panelWidth: number;
  viewportWidth: number;
  gap?: number;
}): { left: number; top: number } {
  const min = Math.max(container.left, 0);
  const max = Math.min(container.right, viewportWidth);
  let x: number;
  if (trigger.left + panelWidth <= max) x = trigger.left;
  else if (trigger.right - panelWidth >= min) x = trigger.right - panelWidth;
  else x = Math.max(min, max - panelWidth);
  return { left: x - container.left, top: trigger.bottom - container.top + gap };
}
