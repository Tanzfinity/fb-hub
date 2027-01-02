import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@/core/tenancy";
import messages from "@/messages/en-GB.json";
import type { FinanceSetup } from "@/modules/finance/setup";

const loadLeftOut = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({
  getTranslations: async () =>
    createTranslator({ locale: "en-GB", messages, namespace: "finance" }),
}));
vi.mock("./context", () => ({ reportBase: async () => ({ meta: [] }) }));
vi.mock("@/modules/finance/link-figure-load", () => ({ loadLeftOut }));
const key = { boxes: [], data: { current: true, workedOutAt: null }, plan: null };
vi.mock("@/modules/finance/key-load", () => ({ loadKeyFigures: async () => key }));
vi.mock("@/modules/finance/gross-load", () => ({
  loadGross: async () => ({
    key,
    g: { nothing: true, late: [] },
    months: [{ month: "2026-10-01", g: null }],
    worked: { properties: [] },
    why: null,
  }),
}));
vi.mock("@/modules/finance/gross-words", async (original) => ({
  ...(await original<typeof import("@/modules/finance/gross-words")>()),
  trustOf: () => [],
  lateWords: () => null,
}));
const { keyFiguresFile } = await import("./key-figures");
const { grossProfitFile } = await import("./gross-profit");

const ws = { organisation: { id: "o" } } as unknown as Workspace;
const setup = { locations: [], closed_locations: [] } as unknown as FinanceSetup;
const o = {
  place: null,
  name: "All",
  month: "2026-12-01",
  now: "2027-01-01",
  generatedAt: new Date("2027-01-02T12:00:00Z"),
};

describe.each([
  ["key figures", keyFiguresFile, "2026-12-01"],
  ["gross profit", grossProfitFile, "2026-10-01"],
] as const)("the file of the %s", (_, file, from) => {
  beforeEach(() => loadLeftOut.mockReset());
  const problems = async () =>
    ((await file(ws, setup, o)).findings ?? []).filter((f) => f.problem).map((f) => f.text);
  it("names the months without the bills that are only in Xero", async () => {
    loadLeftOut.mockResolvedValue([{ location_id: null, month: "2026-12-01", bills: 3 }]);
    expect(await problems()).toEqual([
      expect.stringMatching(/^Bills from December 2026 are in Xero/),
    ]);
    expect(loadLeftOut).toHaveBeenCalledWith(ws, { from, to: "2026-12-01" });
  });
  it("says it when that could not be asked, and nothing when there are none", async () => {
    loadLeftOut.mockResolvedValue(null);
    expect(await problems()).toEqual([expect.stringMatching(/couldn’t check/)]);
    loadLeftOut.mockResolvedValue([]);
    expect(await problems()).toEqual([]);
  });
});
