/**
 * Hides only the given elements that are below the viewport, and shows each one (once) when it
 * scrolls into view. Does nothing under reduced motion or without IntersectionObserver.
 * Returns a cleanup function.
 */
export function prepareReveal(
  elements: Element[],
  viewportHeight: number,
  reducedMotion: boolean,
  Observer: typeof IntersectionObserver | undefined = globalThis.IntersectionObserver,
): () => void {
  if (reducedMotion || !Observer) return () => {};
  const observer = new Observer(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.removeAttribute("data-hidden");
        observer.unobserve(entry.target);
      }
    },
    { rootMargin: "0px 0px -8% 0px" },
  );
  for (const el of elements) {
    if (el.getBoundingClientRect().top <= viewportHeight) continue;
    el.setAttribute("data-hidden", "true");
    observer.observe(el);
  }
  return () => observer.disconnect();
}
