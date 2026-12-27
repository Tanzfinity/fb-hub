import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  backInPhoneMenu,
  closePhoneMenu,
  hashOf,
  isSecondTap,
  leadsHere,
  openPhoneMenu,
  toggleMenuTab,
  viewOf,
} from "./phone-menu-state";

/** A browser's history, as far as the menu uses it. */
function browser(url: string, slow = false) {
  const stack: { url: string; state: unknown }[] = [{ url, state: null }];
  let at = 0;
  const pops = new Set<() => void>();
  const moves: (() => void)[] = [];
  const loc = () => new URL(stack[at].url, "https://x.test");
  const history = {
    get state() {
      return stack[at].state;
    },
    pushState: (state: unknown, _: string, to: string) => {
      stack.splice(at + 1);
      stack.push({ url: to, state });
      at += 1;
    },
    replaceState: (state: unknown, _: string, to: string) => {
      stack[at] = { url: to, state };
    },
    // A real browser moves later, then says so with "popstate".
    go: (n: number) => {
      const move = () => {
        at = Math.max(0, at + n);
        [...pops].forEach((l) => l());
      };
      if (slow) moves.push(move);
      else move();
    },
    back: () => history.go(-1),
  };
  return {
    history,
    addEventListener: (_: string, l: () => void) => pops.add(l),
    removeEventListener: (_: string, l: () => void) => pops.delete(l),
    settle: () => moves.splice(0).forEach((m) => m()),
    get location() {
      return loc();
    },
    get at() {
      return at;
    },
    view: () => viewOf(loc().hash),
  };
}
let w: ReturnType<typeof browser>;
beforeEach(() => {
  w = browser("/app/x?month=2026-12");
  vi.stubGlobal("window", w);
});
afterEach(() => {
  closePhoneMenu();
  vi.unstubAllGlobals();
});

describe("the phone menu's place in the browser's history", () => {
  it("reads only its own addresses", () => {
    expect(viewOf("#menu")).toBe("tiles");
    expect(viewOf("#menu-fnb")).toBe("fnb");
    for (const other of ["", "#leave", "#menu-", "#menu-toString", "#menus"])
      expect(viewOf(other)).toBeNull();
    expect(viewOf(hashOf("settings"))).toBe("settings");
  });

  it("a tile on Home opens its list; Back returns to Home with its address untouched", () => {
    openPhoneMenu("fnb");
    expect(w.view()).toBe("fnb");
    expect(w.location.search).toBe("?month=2026-12");
    backInPhoneMenu();
    expect([w.view(), w.at]).toEqual([null, 0]);
  });

  it("Menu, an area, then Back twice", () => {
    toggleMenuTab(null);
    openPhoneMenu("safety");
    backInPhoneMenu();
    expect(w.view()).toBe("tiles");
    backInPhoneMenu();
    expect([w.view(), w.at]).toEqual([null, 0]);
  });

  it("closing from a list goes back past everything the menu added", () => {
    toggleMenuTab(null);
    openPhoneMenu("safety");
    closePhoneMenu();
    expect([w.view(), w.at]).toEqual([null, 0]);
  });

  it("the Menu tab shows the tiles from a list, then closes, however the list was opened", () => {
    openPhoneMenu("fnb");
    toggleMenuTab("fnb");
    expect([w.view(), w.at]).toEqual(["tiles", 1]);
    toggleMenuTab("tiles");
    expect([w.view(), w.at]).toEqual([null, 0]);
    toggleMenuTab(null);
    openPhoneMenu("fnb");
    toggleMenuTab("fnb");
    expect([w.view(), w.at]).toEqual(["tiles", 1]);
  });

  it("an address opened with the menu in it closes without leaving the app", () => {
    w = browser("/app/x#menu-fnb");
    vi.stubGlobal("window", w);
    backInPhoneMenu();
    expect([w.view(), w.at, w.location.pathname]).toEqual([null, 0, "/app/x"]);
  });

  it("a second closing action before the browser has moved does nothing", () => {
    for (const second of [closePhoneMenu, backInPhoneMenu, () => toggleMenuTab("tiles")]) {
      w = browser("/app/x/tasks", true);
      vi.stubGlobal("window", w);
      w.history.pushState(null, "", "/app/x");
      openPhoneMenu("tiles");
      closePhoneMenu();
      second();
      w.settle();
      expect([w.location.pathname, w.view(), w.at]).toEqual(["/app/x", null, 1]);
      openPhoneMenu("fnb");
      expect(w.view()).toBe("fnb");
      closePhoneMenu();
      w.settle();
    }
  });

  it("still knows its steps after the page has replaced the browser's state (a property change)", () => {
    toggleMenuTab(null);
    openPhoneMenu("fnb");
    w.history.replaceState({}, "", "/app/x?month=2026-12#menu-fnb");
    backInPhoneMenu();
    expect([w.view(), w.at]).toEqual(["tiles", 1]);
    backInPhoneMenu();
    expect([w.view(), w.at]).toEqual([null, 0]);
    openPhoneMenu("spa");
    expect(w.history.state).toEqual({ phoneMenu: 1 });
  });

  it("knows a link to the page that is already open", () => {
    openPhoneMenu("tiles");
    const link = (href: string, extra = {}) => ({
      href: new URL(href, "https://x.test").href,
      target: "",
      ...extra,
    });
    expect(leadsHere(link("/app/x?month=2026-12"))).toBe(true);
    expect(leadsHere(link("/app/x"))).toBe(false);
    expect(leadsHere(link("/app/x/tasks"))).toBe(false);
    expect(leadsHere(link("/app/x?month=2026-12", { target: "_blank" }))).toBe(false);
  });

  it("a quick second tap on the same spot is not a choice in what just opened", () => {
    const tap = (timeStamp: number, clientX = 50, detail = 1) => ({
      timeStamp,
      clientX,
      clientY: 200,
      detail,
    });
    expect(isSecondTap(tap(1000))).toBe(false);
    openPhoneMenu("fnb");
    expect(isSecondTap(tap(1150))).toBe(true);
    expect(isSecondTap(tap(1300))).toBe(true); // a third quick tap neither
    expect(isSecondTap(tap(1750))).toBe(false);
    expect(isSecondTap(tap(1900))).toBe(false); // nothing opened in between
    openPhoneMenu("spa");
    expect(isSecondTap(tap(2000, 200))).toBe(false); // another spot
    openPhoneMenu("fnb");
    expect(isSecondTap(tap(3000, 200))).toBe(false); // later
    openPhoneMenu("spa");
    expect(isSecondTap(tap(3050, 200, 0))).toBe(false); // the keyboard
  });
});
