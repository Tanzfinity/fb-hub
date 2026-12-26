/**
 * Scrolls a row of tabs sideways, if it must, so the open one is on screen: at once, without a movement and without scrolling
 * the page. Again when the row gets another width (a phone that is turned, a font that arrives late).
 */
export function showOpenTab(row: HTMLElement | null) {
  const show = () => {
    const link = row?.querySelector<HTMLElement>("[aria-current=page]");
    if (!row || !link) return;
    const [tab, box] = [link.getBoundingClientRect(), row.getBoundingClientRect()];
    if (tab.right > box.right) row.scrollLeft += tab.right - box.right + 16;
    else if (tab.left < box.left) row.scrollLeft -= box.left - tab.left + 16;
  };
  show();
  if (!row || typeof ResizeObserver === "undefined") return;
  const watch = new ResizeObserver(show);
  watch.observe(row);
  if (row.firstElementChild) watch.observe(row.firstElementChild);
  return () => watch.disconnect();
}
