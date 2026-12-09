import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@/core/tenancy";

/** Which background the Overview header draws: the account's choice, else the device cookie. */

const state = vi.hoisted(() => ({
  row: vi.fn(),
  sign: vi.fn(),
  eqs: [] as [string, string][],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const query = {
      select: () => query,
      eq: (column: string, value: string) => {
        state.eqs.push([column, value]);
        return query;
      },
      maybeSingle: state.row,
    };
    return {
      from: (table: string) => {
        expect(table).toBe("header_backgrounds");
        return query;
      },
      storage: { from: () => ({ createSignedUrl: state.sign }) },
    };
  },
}));

const { loadHeaderBackground } = await import("./header-background");

const ws = {
  user: { id: "user-1", isAnonymous: false },
  organisation: { id: "org-1" },
} as unknown as Workspace;

beforeEach(() => {
  vi.clearAllMocks();
  state.eqs = [];
});

describe("loadHeaderBackground", () => {
  it("uses the account's drawn background, for this person in this business", async () => {
    state.row.mockResolvedValue({ data: { background: "coast", photo_path: null }, error: null });
    expect(await loadHeaderBackground(ws, "tide")).toEqual({ selected: "coast", photoUrl: null });
    expect(state.eqs).toEqual([
      ["organisation_id", "org-1"],
      ["user_id", "user-1"],
    ]);
  });

  it("signs the person's photo for an hour", async () => {
    state.row.mockResolvedValue({
      data: { background: "photo", photo_path: "org-1/user-1/p.jpg" },
      error: null,
    });
    state.sign.mockResolvedValue({ data: { signedUrl: "https://signed/p" }, error: null });
    expect(await loadHeaderBackground(ws, undefined)).toEqual({
      selected: "photo",
      photoUrl: "https://signed/p",
    });
    expect(state.sign).toHaveBeenCalledWith("org-1/user-1/p.jpg", 3600);
  });

  it("falls back to the device cookie, then the default, when nothing is saved or a read fails", async () => {
    state.row.mockResolvedValue({ data: null, error: null });
    expect(await loadHeaderBackground(ws, "skyline")).toEqual({
      selected: "skyline",
      photoUrl: null,
    });
    state.row.mockResolvedValue({ data: null, error: { message: "x" } });
    expect(await loadHeaderBackground(ws, "nonsense")).toEqual({
      selected: "aurora",
      photoUrl: null,
    });
  });

  it("draws the device choice when the saved photo cannot be signed", async () => {
    state.row.mockResolvedValue({
      data: { background: "photo", photo_path: "org-1/user-1/p.jpg" },
      error: null,
    });
    state.sign.mockResolvedValue({ data: null, error: { message: "gone" } });
    expect(await loadHeaderBackground(ws, "tide")).toEqual({ selected: "tide", photoUrl: null });
  });
});
