import { afterEach, describe, expect, it, vi } from "vitest";
import { readOpenGroups, writeOpenGroup } from "./nav-groups-store";

afterEach(() => vi.unstubAllGlobals());

describe("nav groups store", () => {
  it("keeps a toggle in memory when saving fails but reading works", () => {
    const saved = JSON.stringify({ safety: true, people: true });
    vi.stubGlobal("localStorage", {
      getItem: () => saved,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    });
    expect(readOpenGroups()).toEqual({ safety: true, people: true });
    writeOpenGroup("safety", false);
    expect(readOpenGroups()).toEqual({ safety: false, people: true });
    // Same object while nothing changes (useSyncExternalStore needs a stable snapshot).
    expect(readOpenGroups()).toBe(readOpenGroups());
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
    writeOpenGroup("property", true);
    expect(readOpenGroups().property).toBe(true);
  });
});
