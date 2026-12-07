import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Store = typeof import("./nav-groups-store");
let store: Store;

// Each test gets a fresh copy of the module, so memory and cached values never leak between them.
beforeEach(async () => {
  vi.resetModules();
  store = await import("./nav-groups-store");
});
afterEach(() => vi.unstubAllGlobals());

/** A working localStorage whose writes can be made to fail. */
function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const s = {
    failWrites: false,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (s.failWrites) throw new Error("QuotaExceededError");
      data.set(k, v);
    },
    stored: () => JSON.parse(data.get("fbhub-nav-groups") ?? "{}") as Record<string, boolean>,
  };
  return s;
}

describe("nav groups store", () => {
  it("keeps a toggle in memory when saving fails but reading works", () => {
    const saved = JSON.stringify({ safety: true, people: true });
    vi.stubGlobal("localStorage", {
      getItem: () => saved,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    });
    expect(store.readOpenGroups()).toEqual({ safety: true, people: true });
    store.writeOpenGroup("safety", false);
    expect(store.readOpenGroups()).toEqual({ safety: false, people: true });
    // Same object while nothing changes (useSyncExternalStore needs a stable snapshot).
    expect(store.readOpenGroups()).toBe(store.readOpenGroups());
  });

  it("uses memory when storage is blocked entirely", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("SecurityError");
      },
    });
    store.writeOpenGroup("property", true);
    expect(store.readOpenGroups().property).toBe(true);
  });

  it("starts with nothing remembered in each test (no state from earlier tests)", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    expect(store.readOpenGroups()).toEqual({});
  });

  it("lets a later successful save win over a toggle kept in memory", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    storage.failWrites = true;
    store.writeOpenGroup("safety", true);
    expect(store.readOpenGroups().safety).toBe(true);
    storage.failWrites = false;
    store.writeOpenGroup("safety", false);
    expect(storage.stored()).toEqual({ safety: false });
    expect(store.readOpenGroups().safety).toBe(false);
  });

  it("keeps other unsaved toggles when a later save succeeds", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    storage.failWrites = true;
    store.writeOpenGroup("people", true);
    storage.failWrites = false;
    store.writeOpenGroup("safety", true);
    // The successful save carries the earlier unsaved toggle with it.
    expect(storage.stored()).toEqual({ people: true, safety: true });
    expect(store.readOpenGroups()).toEqual({ people: true, safety: true });
  });
});
