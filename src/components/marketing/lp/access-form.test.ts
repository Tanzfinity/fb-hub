import { describe, expect, it, vi } from "vitest";

import { whenVisible } from "./when-visible";

class FakeObserver {
  static last: FakeObserver;
  disconnected = false;
  observed: Element[] = [];
  constructor(public cb: (entries: { isIntersecting: boolean }[]) => void) {
    FakeObserver.last = this;
  }
  observe(el: Element) {
    this.observed.push(el);
  }
  disconnect() {
    this.disconnected = true;
  }
  fire(isIntersecting: boolean) {
    this.cb([{ isIntersecting }]);
  }
}

const el = {} as Element;
const Observer = FakeObserver as unknown as typeof IntersectionObserver;

describe("whenVisible", () => {
  it("does nothing until the element comes into view, then runs once", () => {
    const load = vi.fn();
    whenVisible(el, load, Observer);
    expect(FakeObserver.last.observed).toEqual([el]);
    expect(load).not.toHaveBeenCalled();
    FakeObserver.last.fire(false);
    expect(load).not.toHaveBeenCalled();
    FakeObserver.last.fire(true);
    FakeObserver.last.fire(true);
    expect(load).toHaveBeenCalledTimes(1);
    expect(FakeObserver.last.disconnected).toBe(true);
  });

  it("stops watching when cleaned up", () => {
    const load = vi.fn();
    const stop = whenVisible(el, load, Observer);
    stop();
    expect(FakeObserver.last.disconnected).toBe(true);
    FakeObserver.last.fire(true);
    expect(load).not.toHaveBeenCalled();
  });

  it("runs straight away where IntersectionObserver does not exist", () => {
    const load = vi.fn();
    whenVisible(el, load, undefined);
    expect(load).toHaveBeenCalledTimes(1);
  });
});
