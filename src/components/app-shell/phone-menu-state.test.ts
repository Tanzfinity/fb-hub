import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  backInPhoneMenu,
  closePhoneMenu,
  hashOf,
  openPhoneMenu,
  toggleMenuTab,
  viewOf,
} from "./phone-menu-state";

/** A browser's history, as far as the menu uses it. */
function browser(url: string) {
  const stack: { url: string; state: unknown }[] = [{ url, state: null }];
  let at = 0;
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
    go: (n: number) => {
      at = Math.max(0, at + n);
    },
    back: () => history.go(-1),
  };
  return {
    history,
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
afterEach(() => vi.unstubAllGlobals());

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
});
