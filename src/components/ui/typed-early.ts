"use client";

import * as React from "react";

type Box = HTMLInputElement | HTMLTextAreaElement;

/**
 * Hands over what somebody typed before the page had started. React leaves that text in the box but
 * doesn't tell the form, so a box driven by state (`value`) went back to its first value at the next
 * change, and the words were gone. The browser's own event tells the form, as if it was typed now.
 */
export function handOverTyped(box: Box, known: string) {
  const typed = box.value;
  if (typed === known) return false;
  const write = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), "value")?.set;
  // React compares with the last value it saw written: first what the form knows, then what was typed.
  box.value = known;
  write?.call(box, typed);
  return box.dispatchEvent(new Event("input", { bubbles: true }));
}

/** For a text box driven by state: gives a ref that hands over early typing once, when the page starts. */
export function useTypedEarly<T extends Box>(
  ref: React.Ref<T> | undefined,
  value: React.ComponentProps<"input">["value"],
) {
  const box = React.useRef<T>(null);
  const first = React.useRef(String(value ?? ""));
  React.useImperativeHandle(ref, () => box.current!, []);
  React.useEffect(() => {
    if (box.current) handOverTyped(box.current, first.current);
  }, []);
  return box;
}
