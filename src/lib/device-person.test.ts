import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { watchDevicePerson } from "./device-person";

let store: Map<string, string>;
let page: EventTarget;
beforeEach(() => {
  store = new Map();
  page = new EventTarget();
  vi.stubGlobal("window", page);
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
});
afterEach(() => vi.unstubAllGlobals());

/** What a page of somebody in another tab does to this one. */
function otherTab(id: string) {
  store.set("fbhub:person", id);
  page.dispatchEvent(new Event("storage"));
}

it("locks the page as soon as somebody else opens theirs, and opens it when the person is back", () => {
  const told: boolean[] = [];
  watchDevicePerson("anna", "anna", (other) => told.push(other));
  expect(told).toEqual([]);
  otherTab("ben");
  expect(told).toEqual([true]);
  otherTab("anna");
  expect(told).toEqual([true, false]);
});

it("notices on coming back to a tab that was asleep", () => {
  const told: boolean[] = [];
  watchDevicePerson("anna", "anna", (other) => told.push(other));
  store.set("fbhub:person", "ben");
  page.dispatchEvent(new Event("focus"));
  expect(told).toEqual([true]);
});

it("a refresh of Anna's page that already answers for Ben locks it at once", () => {
  const told: boolean[] = [];
  watchDevicePerson("anna", "ben", (other) => told.push(other));
  expect(told).toEqual([true]);
  expect(store.get("fbhub:person")).toBe("ben");
});

it("says nothing when storage is blocked, and stops when the page is left", () => {
  const told: boolean[] = [];
  const stop = watchDevicePerson("anna", "anna", (other) => told.push(other));
  stop();
  otherTab("ben");
  expect(told).toEqual([]);
  vi.stubGlobal("localStorage", {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
  });
  watchDevicePerson("anna", "anna", (other) => told.push(other));
  expect(told).toEqual([]);
});
