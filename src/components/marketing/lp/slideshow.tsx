"use client";

import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { Children, useEffect, useReducer, useRef, type ReactNode } from "react";

import type { LandingCopy } from "./copy";
import { initialSlides, slidesReducer, startAutoplay } from "./slideshow-state";
import styles from "./slideshow.module.css";

/**
 * A swipeable row of feature cards (CSS scroll snap, so it works without JavaScript) that moves
 * on every 4.5 s and loops. Hover or focus inside pauses it; so does the pause button and a
 * reduced-motion preference.
 */
export function Slideshow({
  labels,
  titles,
  children,
}: {
  labels: LandingCopy["slides"];
  titles: string[];
  children: ReactNode;
}) {
  const slides = Children.toArray(children);
  const [state, dispatch] = useReducer(slidesReducer, initialSlides(slides.length, false));
  const stateRef = useRef(state);
  const row = useRef<HTMLUListElement>(null);
  const fromScroll = useRef(false);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    dispatch({ type: "reducedMotion", value: query.matches });
    const onChange = () => dispatch({ type: "reducedMotion", value: query.matches });
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useEffect(() => startAutoplay(() => stateRef.current, dispatch), []);

  // Scroll the row to the current card (not when the person scrolled it there).
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    if (fromScroll.current) {
      fromScroll.current = false;
      return;
    }
    const card = el.children[state.index] as HTMLElement | undefined;
    if (!card) return;
    const left = Math.min(card.offsetLeft - el.offsetLeft, el.scrollWidth - el.clientWidth);
    el.scrollTo({ left, behavior: state.reducedMotion ? "auto" : "smooth" });
  }, [state.index, state.reducedMotion]);

  // When the person swipes, mark the card nearest the start as current.
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function onScroll() {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!el) return;
        const cards = [...el.children] as HTMLElement[];
        const atEnd = el.scrollLeft >= el.scrollWidth - el.clientWidth - 4;
        if (atEnd && stateRef.current.index >= cards.length - 3) return;
        let best = 0;
        cards.forEach((c, i) => {
          const d = Math.abs(c.offsetLeft - el.offsetLeft - el.scrollLeft);
          const bd = Math.abs(cards[best].offsetLeft - el.offsetLeft - el.scrollLeft);
          if (d < bd) best = i;
        });
        if (best !== stateRef.current.index) {
          fromScroll.current = true;
          dispatch({ type: "seen", index: best });
        }
      }, 120);
    }
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      clearTimeout(timer);
      el.removeEventListener("scroll", onScroll);
    };
  }, []);

  return (
    <div
      className={styles.root}
      role="region"
      aria-roledescription="carousel"
      aria-label={labels.label}
      onMouseEnter={() => dispatch({ type: "hover", value: true })}
      onMouseLeave={() => dispatch({ type: "hover", value: false })}
      onFocus={() => dispatch({ type: "focus", value: true })}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          dispatch({ type: "focus", value: false });
        }
      }}
    >
      <div className={styles.controls}>
        <button
          type="button"
          className={styles.round}
          aria-label={labels.previous}
          onClick={() => dispatch({ type: "prev" })}
        >
          <ChevronLeft aria-hidden className="size-5" />
        </button>
        <button
          type="button"
          className={styles.round}
          aria-label={labels.next}
          onClick={() => dispatch({ type: "next" })}
        >
          <ChevronRight aria-hidden className="size-5" />
        </button>
      </div>
      <ul ref={row} className={styles.row} tabIndex={0}>
        {slides.map((slide, i) => (
          <li
            key={i}
            className={styles.slide}
            aria-roledescription="slide"
            aria-label={`${i + 1} / ${slides.length}: ${titles[i] ?? ""}`}
          >
            {slide}
          </li>
        ))}
      </ul>
      <div className={styles.dotsBar}>
        <button
          type="button"
          className={styles.pause}
          aria-pressed={state.paused}
          aria-label={labels.pause}
          title={state.paused ? labels.play : labels.pause}
          onClick={() => dispatch({ type: "togglePause" })}
        >
          {state.paused ? (
            <Play aria-hidden className="size-4" />
          ) : (
            <Pause aria-hidden className="size-4" />
          )}
        </button>
        <div className={styles.dots}>
          {slides.map((_, i) => (
            <button
              key={i}
              type="button"
              className={styles.dot}
              aria-label={labels.show.replace("{n}", String(i + 1))}
              aria-current={i === state.index ? true : undefined}
              onClick={() => dispatch({ type: "go", index: i })}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
