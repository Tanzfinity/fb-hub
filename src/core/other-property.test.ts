import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "./tenancy";

const from = vi.fn();
const getCurrentProperty = vi.fn();
let answer: { data: { location_id: string }[] | null; error: { code: string } | null };
const asked: unknown[][] = [];
function query() {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "is", "gte", "limit"])
    q[m] = (...a: unknown[]) => {
      asked.push([m, ...a]);
      return q;
    };
  q.then = (done: (v: typeof answer) => unknown) => done(answer);
  return q;
}
vi.mock("server-only", () => ({}));
vi.mock("@/lib/log", () => ({ getLogger: () => ({ error: () => {} }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from }) }));
vi.mock("./properties", () => ({ getCurrentProperty: () => getCurrentProperty() }));

const { propertiesWith } = await import("./other-property");

const ws = { organisation: { id: "org" } } as unknown as Workspace;
const house = { id: "house", name: "Oakmere House" };
const brasserie = { id: "brasserie", name: "Oakmere Brasserie" };
const inn = { id: "inn", name: "The Inn" };

beforeEach(() => {
  asked.length = 0;
  from.mockReset().mockImplementation(query);
  getCurrentProperty.mockResolvedValue({ current: brasserie, properties: [house, brasserie, inn] });
  answer = { data: [], error: null };
});

describe("where an empty page's records are", () => {
  it("names only the other properties that have some, once each", async () => {
    answer = { data: [{ location_id: "house" }, { location_id: "house" }], error: null };
    expect(await propertiesWith(ws, "rooms")).toEqual({ current: brasserie, others: [house] });
    expect(from).toHaveBeenCalledWith("hk_rooms");
    expect(asked).toContainEqual(["in", "location_id", ["house", "inn"]]);
  });

  it("says nothing when no other property has any, or the read failed", async () => {
    expect(await propertiesWith(ws, "events")).toBeNull();
    answer = { data: null, error: { code: "57014" } };
    expect(await propertiesWith(ws, "stock")).toBeNull();
  });

  it("asks nothing for someone with one property", async () => {
    getCurrentProperty.mockResolvedValue({ current: brasserie, properties: [brasserie] });
    expect(await propertiesWith(ws, "rooms")).toBeNull();
    expect(from).not.toHaveBeenCalled();
  });
});
