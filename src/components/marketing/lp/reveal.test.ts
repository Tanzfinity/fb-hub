import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { prepareReveal } from "./reveal-logic";

type FakeEl = Element & { attrs: Record<string, string> };

function el(top: number): FakeEl {
  const attrs: Record<string, string> = {};
  return {
    attrs,
    getBoundingClientRect: () => ({ top }) as DOMRect,
    setAttribute: (k: string, v: string) => (attrs[k] = v),
    removeAttribute: (k: string) => delete attrs[k],
  } as unknown as FakeEl;
}

class FakeObserver {
  static last: FakeObserver;
  observed: Element[] = [];
  unobserved: Element[] = [];
  constructor(public cb: (entries: { isIntersecting: boolean; target: Element }[]) => void) {
    FakeObserver.last = this;
  }
  observe(e: Element) {
    this.observed.push(e);
  }
  unobserve(e: Element) {
    this.unobserved.push(e);
  }
  disconnect() {}
}
const Observer = FakeObserver as unknown as typeof IntersectionObserver;

describe("reveal", () => {
  it("never hides what is already on screen", () => {
    const top = el(100);
    const below = el(2000);
    prepareReveal([top, below], 800, false, Observer);
    expect(top.attrs["data-hidden"]).toBeUndefined();
    expect(below.attrs["data-hidden"]).toBe("true");
    expect(FakeObserver.last.observed).toEqual([below]);
  });

  it("shows an element once the observer reports it, then stops watching it", () => {
    const below = el(2000);
    prepareReveal([below], 800, false, Observer);
    FakeObserver.last.cb([{ isIntersecting: true, target: below }]);
    expect(below.attrs["data-hidden"]).toBeUndefined();
    expect(FakeObserver.last.unobserved).toEqual([below]);
  });

  it("hides nothing under reduced motion or without IntersectionObserver", () => {
    const below = el(2000);
    prepareReveal([below], 800, true, Observer);
    expect(below.attrs["data-hidden"]).toBeUndefined();
    prepareReveal([below], 800, false, undefined);
    expect(below.attrs["data-hidden"]).toBeUndefined();
  });
});

describe("landing motion CSS", () => {
  const dir = __dirname;
  const files = readdirSync(dir).filter((f) => f.endsWith(".css"));

  /** Removes every `@media (prefers-reduced-motion: no-preference) { … }` block. */
  function outsideNoPreference(css: string): string {
    let out = css;
    for (;;) {
      const m = /@media\s*\(prefers-reduced-motion:\s*no-preference\)\s*\{/.exec(out);
      if (!m) return out;
      let depth = 1;
      let i = m.index + m[0].length;
      while (i < out.length && depth > 0) {
        if (out[i] === "{") depth += 1;
        if (out[i] === "}") depth -= 1;
        i += 1;
      }
      out = out.slice(0, m.index) + out.slice(i);
    }
  }

  it("keeps every animation inside a no-preference block", () => {
    for (const f of files) {
      const rest = outsideNoPreference(readFileSync(join(dir, f), "utf8"));
      expect(rest, f).not.toMatch(/animation|@keyframes/);
    }
  });

  it("has reveal and drift rules, and the drift lasts no more than 5 s", () => {
    const css = readFileSync(join(dir, "lp.module.css"), "utf8");
    expect(css).toMatch(/\[data-hidden="true"\]/);
    const drift = /animation:\s*([\w-]+)\s+([\d.]+)s[^;]*?\s(\d+)\s/.exec(css);
    expect(drift).not.toBeNull();
    expect(Number(drift![2]) * Number(drift![3])).toBeLessThanOrEqual(5);
  });
});
