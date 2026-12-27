/** Air between a panel and its button, and between a panel and the bar or header. */
const GAP = 8;

/**
 * Where a panel opens between the header (`from`) and the bar (`to`), and how high it may be: under
 * its button, or above it when it does not fit there and there is more room. Longer than that, it
 * scrolls inside.
 */
export function placePanel(p: {
  from: number;
  to: number;
  anchorTop: number;
  anchorBottom: number;
  /** The whole list's height. */
  height: number;
}): { up: boolean; max: number } {
  const below = p.to - p.anchorBottom - 2 * GAP;
  const above = p.anchorTop - p.from - 2 * GAP;
  const up = below < p.height && above > below;
  return { up, max: Math.max(0, up ? above : below) };
}
