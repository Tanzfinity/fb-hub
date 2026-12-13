import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "@/messages/en-GB.json";

import { Slideshow } from "./slideshow";
import { AUTOPLAY_MS, initialSlides, slidesReducer, startAutoplay } from "./slideshow-state";

const labels = messages.landing.slides;

function run(state = initialSlides(6, false)) {
  let s = state;
  const stop = startAutoplay(
    () => s,
    (action) => {
      s = slidesReducer(s, action);
    },
  );
  return { get: () => s, set: (n: typeof s) => (s = n), stop };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("slideshow state", () => {
  it("advances after 4500 ms and loops", () => {
    vi.useFakeTimers();
    expect(AUTOPLAY_MS).toBe(4500);
    const r = run({ ...initialSlides(6, false), index: 5 });
    vi.advanceTimersByTime(4499);
    expect(r.get().index).toBe(5);
    vi.advanceTimersByTime(1);
    expect(r.get().index).toBe(0);
    r.stop();
  });

  it("does not advance while paused, focused, hovered or under reduced motion", () => {
    vi.useFakeTimers();
    for (const patch of [
      { paused: true },
      { focus: true },
      { hover: true },
      { reducedMotion: true },
    ]) {
      const r = run({ ...initialSlides(6, false), ...patch });
      vi.advanceTimersByTime(4500 * 3);
      expect(r.get().index, JSON.stringify(patch)).toBe(0);
      r.stop();
    }
  });

  it("starts paused for people who prefer reduced motion", () => {
    expect(initialSlides(6, true).reducedMotion).toBe(true);
  });

  it("wraps next and previous", () => {
    const s = initialSlides(6, false);
    expect(slidesReducer(s, { type: "prev" }).index).toBe(5);
    expect(slidesReducer({ ...s, index: 5 }, { type: "next" }).index).toBe(0);
  });

  it("goes to a chosen slide and toggles pause", () => {
    const s = initialSlides(6, false);
    expect(slidesReducer(s, { type: "go", index: 3 }).index).toBe(3);
    expect(slidesReducer(s, { type: "go", index: 9 }).index).toBe(0);
    expect(slidesReducer(s, { type: "togglePause" }).paused).toBe(true);
    expect(slidesReducer({ ...s, paused: true }, { type: "togglePause" }).paused).toBe(false);
  });
});

describe("slideshow markup", () => {
  const html = renderToStaticMarkup(
    <Slideshow labels={labels} titles={Object.values(labels.items)}>
      {Object.values(labels.items).map((t) => (
        <p key={t}>{t}</p>
      ))}
    </Slideshow>,
  );

  it("renders a dot per slide with the first marked current", () => {
    const dots = [...html.matchAll(/<button[^>]*aria-label="Show card (\d)"[^>]*>/g)];
    expect(dots.map((d) => d[1])).toEqual(["1", "2", "3", "4", "5", "6"]);
    expect(dots[0][0]).toMatch(/aria-current="true"/);
    expect(dots[1][0]).not.toMatch(/aria-current/);
  });

  it("has a pause button with aria-pressed and previous/next buttons", () => {
    expect(html).toMatch(
      /<button[^>]*aria-pressed="false"[^>]*aria-label="Pause slideshow"|<button[^>]*aria-label="Pause slideshow"[^>]*aria-pressed="false"/,
    );
    expect(html).toContain('aria-label="Previous card"');
    expect(html).toContain('aria-label="Next card"');
  });

  it("puts every slide in the markup (works without JavaScript)", () => {
    for (const t of Object.values(labels.items)) expect(html).toContain(`<p>${t}</p>`);
  });
});
