import { describe, expect, it, vi } from "vitest";
import { bringIntoView } from "./into-view";

const message = (top: number, bottom: number) => ({
  getBoundingClientRect: () => ({ top, bottom }) as DOMRect,
  scrollIntoView: vi.fn(),
  focus: vi.fn(),
});

describe("bringIntoView", () => {
  it.each([
    ["far above the button", -2145, -2085],
    ["under the phone header", 20, 60],
    ["behind the bar at the bottom", 700, 760],
  ])("moves the screen and the focus to an error %s", (_, top, bottom) => {
    const el = message(top, bottom);
    bringIntoView(el, 780);
    expect(el.scrollIntoView).toHaveBeenCalledWith({ block: "center" });
    expect(el.focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it("leaves the screen alone when the error can be seen", () => {
    const el = message(200, 260);
    bringIntoView(el, 780);
    expect(el.scrollIntoView).not.toHaveBeenCalled();
    expect(el.focus).not.toHaveBeenCalled();
  });
});
