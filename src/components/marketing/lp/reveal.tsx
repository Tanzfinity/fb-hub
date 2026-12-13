"use client";

import { useEffect } from "react";

import { prepareReveal } from "./reveal-logic";

/** Mount once on the landing page: gently reveals `[data-reveal]` blocks as they scroll in. */
export function Reveal() {
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const elements = [...document.querySelectorAll("[data-reveal]")];
    return prepareReveal(elements, window.innerHeight, reduced);
  }, []);
  return null;
}
