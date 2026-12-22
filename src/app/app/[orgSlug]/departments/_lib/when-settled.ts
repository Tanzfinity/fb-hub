/** Never wait longer than this for the page to finish arriving. */
export const SETTLE_LIMIT_MS = 6_000;

type Page = {
  readyState: () => DocumentReadyState;
  onLoad: (go: () => void) => () => void;
};

const browser: Page = {
  readyState: () => document.readyState,
  onLoad: (go) => {
    window.addEventListener("load", go, { once: true });
    return () => window.removeEventListener("load", go);
  },
};

/**
 * Runs `run` once, after the page has arrived and been painted: the streamed panels and cards
 * come first. The returned function cancels it, so an effect that is set up, torn down and set
 * up again (StrictMode) or a page that is left at once runs it once or not at all.
 */
export function whenSettled(run: () => void, page: Page = browser): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let started = false;
  const go = () => {
    if (started) return;
    started = true;
    clearTimeout(timer);
    // A new task: the paint in progress is finished first.
    timer = setTimeout(run, 0);
  };
  const off = page.onLoad(go);
  if (page.readyState() === "complete") go();
  else timer = setTimeout(go, SETTLE_LIMIT_MS);
  return () => {
    started = true;
    clearTimeout(timer);
    off();
  };
}
