"use client";

/**
 * Which navigation groups someone has opened, remembered on this device. A
 * convenience only: every read and write is wrapped, and the menu works the same
 * (only the current page's group open) when storage is blocked or empty.
 */

const KEY = "fbhub-nav-groups";
const EMPTY: Record<string, boolean> = Object.freeze({}) as Record<string, boolean>;
const listeners = new Set<() => void>();

let cachedRaw: string | null = null;
let cached: Record<string, boolean> = EMPTY;
// Used when storage is blocked, so a group still opens and closes on this page.
let memory: Record<string, boolean> = EMPTY;

export function readOpenGroups(): Record<string, boolean> {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return memory;
  }
  if (raw === cachedRaw) return cached;
  cachedRaw = raw;
  cached = EMPTY;
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
        cached = Object.fromEntries(
          Object.entries(parsed).filter((e): e is [string, boolean] => typeof e[1] === "boolean"),
        );
    } catch {
      // Damaged value: start again from nothing.
    }
  }
  return cached;
}

/** Server and first client render: nothing remembered. */
export const serverOpenGroups = () => EMPTY;

export function writeOpenGroup(key: string, open: boolean) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readOpenGroups(), [key]: open }));
  } catch {
    // Storage unavailable: the choice lasts until the next page load.
    memory = { ...memory, [key]: open };
  }
  listeners.forEach((l) => l());
}

export function subscribeOpenGroups(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
