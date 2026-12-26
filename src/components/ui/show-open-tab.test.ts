import { afterEach, expect, it, vi } from "vitest";
import { showOpenTab } from "./show-open-tab";

afterEach(() => vi.unstubAllGlobals());

/** Enough of a row of tabs: its own width, and where the open tab is. */
function rowOf(width: number, tab: [number, number]) {
  const row = {
    scrollLeft: 0,
    width,
    firstElementChild: {},
    getBoundingClientRect: () => ({ left: 0, right: row.width }),
    querySelector: () => ({
      getBoundingClientRect: () => ({
        left: tab[0] - row.scrollLeft,
        right: tab[1] - row.scrollLeft,
      }),
    }),
  };
  return row;
}
const open = (row: ReturnType<typeof rowOf>) => showOpenTab(row as unknown as HTMLElement);

it("moves the row only when the open tab is not on screen", () => {
  const wide = rowOf(800, [300, 400]);
  open(wide);
  expect(wide.scrollLeft).toBe(0);
  const phone = rowOf(328, [300, 400]);
  open(phone);
  expect(phone.scrollLeft).toBe(88);
  const past = rowOf(328, [100, 180]);
  past.scrollLeft = 150;
  open(past);
  expect(past.scrollLeft).toBe(84);
});

it("does it again when the row gets narrower, and stops when it is gone", () => {
  let changed = () => {};
  const disconnect = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(then: () => void) {
        changed = then;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  const row = rowOf(800, [300, 400]);
  const stop = open(row);
  row.width = 328;
  changed();
  expect(row.scrollLeft).toBe(88);
  stop?.();
  expect(disconnect).toHaveBeenCalled();
});
