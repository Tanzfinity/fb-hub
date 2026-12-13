/**
 * Runs `run` once, the first time `el` comes near the viewport, then stops watching.
 * Returns a cleanup function. Without IntersectionObserver it runs at once.
 */
export function whenVisible(
  el: Element,
  run: () => void,
  Observer: typeof IntersectionObserver | undefined = globalThis.IntersectionObserver,
): () => void {
  if (!Observer) {
    run();
    return () => {};
  }
  let done = false;
  const observer = new Observer(
    (entries) => {
      if (done || !entries.some((e) => e.isIntersecting)) return;
      done = true;
      observer.disconnect();
      run();
    },
    { rootMargin: "400px 0px" },
  );
  observer.observe(el);
  return () => {
    done = true;
    observer.disconnect();
  };
}
