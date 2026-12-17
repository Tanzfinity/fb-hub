import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_RECENT, addRecent, recentHrefs, recentItems, rememberPage } from "./recent-pages";

const store = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
};

afterEach(() => vi.unstubAllGlobals());

describe("addRecent (Phase A1, 17/12/2026)", () => {
  it("puts the page first, once, and keeps the last five", () => {
    expect(MAX_RECENT).toBe(5);
    expect(addRecent(["/a", "/b"], "/b")).toEqual(["/b", "/a"]);
    expect(addRecent(["/1", "/2", "/3", "/4", "/5"], "/6")).toEqual(["/6", "/1", "/2", "/3", "/4"]);
  });
});

describe("recentItems", () => {
  it("keeps only pages the person still has, newest first", () => {
    const items = [
      { href: "/a", label: "A" },
      { href: "/b", label: "B" },
    ];
    expect(recentItems(items, ["/b", "/gone", "/a"]).map((i) => i.label)).toEqual(["B", "A"]);
  });
});

describe("rememberPage and recentHrefs", () => {
  it("are kept per business in the browser", () => {
    vi.stubGlobal("localStorage", store());
    rememberPage("oak", "/app/oak/rota");
    rememberPage("oak", "/app/oak/tasks");
    rememberPage("elm", "/app/elm/staff");
    expect(recentHrefs("oak")).toEqual(["/app/oak/tasks", "/app/oak/rota"]);
    expect(recentHrefs("elm")).toEqual(["/app/elm/staff"]);
  });

  it("never throw: no storage, blocked storage or a bad value give an empty list", () => {
    expect(recentHrefs("oak")).toEqual([]);
    expect(() => rememberPage("oak", "/x")).not.toThrow();
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    expect(recentHrefs("oak")).toEqual([]);
    expect(() => rememberPage("oak", "/x")).not.toThrow();
    const s = store();
    s.setItem("taventra.recent.oak", '{"not":"a list"}');
    vi.stubGlobal("localStorage", s);
    expect(recentHrefs("oak")).toEqual([]);
  });
});
