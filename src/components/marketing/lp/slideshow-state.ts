/** Feature slideshow behaviour, kept free of the DOM so it can be tested with fake timers. */
export const AUTOPLAY_MS = 4500;

export type SlidesState = {
  index: number;
  count: number;
  /** Paused with the pause button. */
  paused: boolean;
  hover: boolean;
  focus: boolean;
  reducedMotion: boolean;
};

export type SlidesAction =
  | { type: "next" | "prev" | "togglePause" | "tick" }
  | { type: "go"; index: number }
  | { type: "seen"; index: number }
  | { type: "hover" | "focus" | "reducedMotion"; value: boolean };

export function initialSlides(count: number, reducedMotion: boolean): SlidesState {
  return { index: 0, count, paused: false, hover: false, focus: false, reducedMotion };
}

export function canAutoplay(s: SlidesState): boolean {
  return s.count > 1 && !s.paused && !s.hover && !s.focus && !s.reducedMotion;
}

const wrap = (i: number, count: number) => ((i % count) + count) % count;

export function slidesReducer(s: SlidesState, a: SlidesAction): SlidesState {
  switch (a.type) {
    case "next":
      return { ...s, index: wrap(s.index + 1, s.count) };
    case "prev":
      return { ...s, index: wrap(s.index - 1, s.count) };
    case "tick":
      return canAutoplay(s) ? { ...s, index: wrap(s.index + 1, s.count) } : s;
    case "go":
      return { ...s, index: a.index >= 0 && a.index < s.count ? a.index : 0 };
    case "seen":
      return a.index === s.index ? s : { ...s, index: wrap(a.index, s.count) };
    case "togglePause":
      return { ...s, paused: !s.paused };
    case "hover":
      return { ...s, hover: a.value };
    case "focus":
      return { ...s, focus: a.value };
    case "reducedMotion":
      return { ...s, reducedMotion: a.value };
  }
}

/** Sends a tick every AUTOPLAY_MS while autoplay is allowed. Returns a stop function. */
export function startAutoplay(
  get: () => SlidesState,
  dispatch: (a: SlidesAction) => void,
): () => void {
  const id = setInterval(() => {
    if (canAutoplay(get())) dispatch({ type: "tick" });
  }, AUTOPLAY_MS);
  return () => clearInterval(id);
}
