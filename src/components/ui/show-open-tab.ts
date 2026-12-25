/** Scrolls a row of tabs sideways, if it must, so the open one is on screen. */
export function showOpenTab(row: HTMLElement | null) {
  const link = row?.querySelector<HTMLElement>("[aria-current=page]");
  if (!row || !link) return;
  const right = link.getBoundingClientRect().right - row.getBoundingClientRect().right;
  if (right > 0) row.scrollLeft += right + 16;
}
