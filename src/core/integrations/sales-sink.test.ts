import { describe, expect, it, vi } from "vitest";
import { createSalesSink, londonHourToUtc, salesRowFromRecord } from "./sales-sink";
import type { RecordSink } from "./runner";
import type { ExternalRecord } from "./types";

const hour = (
  hourStart: string,
  net: number,
  extra: Record<string, number> = {},
): ExternalRecord => ({
  externalType: "sale_hour",
  externalId: hourStart,
  entityType: "sales_hour",
  data: { hour_start: hourStart, net_pence: net, ...extra },
});
const ref = {
  entityId: "e1",
  isNew: true,
  organisationId: "o1",
  connectionId: "c1",
  runId: "run-1",
};

describe("londonHourToUtc", () => {
  it("takes an hour off in British Summer Time", () => {
    expect(londonHourToUtc("2026-07-01T12:00")).toBe("2026-07-01T11:00:00.000Z");
  });
  it("keeps the hour in winter", () => {
    expect(londonHourToUtc("2026-12-18T18:00")).toBe("2026-12-18T18:00:00.000Z");
  });
  it("handles the night the clocks change", () => {
    // 29/03/2026: 01:00 GMT becomes 02:00 BST; 03:00 BST is 02:00 UTC
    expect(londonHourToUtc("2026-03-29T03:00")).toBe("2026-03-29T02:00:00.000Z");
    expect(londonHourToUtc("2026-03-29T00:00")).toBe("2026-03-29T00:00:00.000Z");
  });
  it("refuses anything that is not a whole hour", () => {
    expect(londonHourToUtc("2026-07-01T12:30")).toBeNull();
    expect(londonHourToUtc("yesterday")).toBeNull();
    expect(londonHourToUtc("2026-13-01T12:00")).toBeNull();
  });
});

describe("salesRowFromRecord", () => {
  it("turns a till hour into an hourly row in UTC", () => {
    expect(
      salesRowFromRecord(hour("2026-12-18T12:00", 48250, { covers: 31, transactions: 22 })),
    ).toEqual({
      starts_at: "2026-12-18T12:00:00.000Z",
      net_pence: 48250,
      covers: 31,
      transactions: 22,
    });
  });
  it("turns a whole-day figure into a daily row with its type of sale", () => {
    const rec: ExternalRecord = {
      externalType: "revenue_day",
      externalId: "2026-12-17",
      entityType: "sales_day",
      data: { day: "2026-12-17", net_pence: 250000, stream: "rooms" },
    };
    expect(salesRowFromRecord(rec)).toEqual({
      day: "2026-12-17",
      net_pence: 250000,
      stream: "rooms",
    });
  });
  it("ignores records that are not sales", () => {
    expect(
      salesRowFromRecord({
        externalType: "x",
        externalId: "1",
        entityType: "pms_daily_figure",
        data: {},
      }),
    ).toBeNull();
  });
  it("refuses sales without whole pence or with negative money", () => {
    expect(() => salesRowFromRecord(hour("2026-12-18T12:00", 12.5))).toThrow();
    expect(() => salesRowFromRecord(hour("2026-12-18T12:00", -1))).toThrow();
    expect(() => salesRowFromRecord(hour("2026-12-18T12:15", 100))).toThrow();
  });
});

describe("createSalesSink", () => {
  it("writes sales through the database function for the run, and passes other records on", async () => {
    const rpc = vi.fn(async () => ({ data: 1, error: null }));
    const next = vi.fn<RecordSink>(async () => undefined);
    const sink = createSalesSink({ rpc }, next);
    await sink(hour("2026-12-18T12:00", 100), ref);
    const other: ExternalRecord = {
      externalType: "x",
      externalId: "1",
      entityType: "reservation",
      data: {},
    };
    await sink(other, ref);
    expect(rpc).toHaveBeenCalledWith("integration_write_sales", {
      p_run: "run-1",
      p_rows: [{ starts_at: "2026-12-18T12:00:00.000Z", net_pence: 100 }],
    });
    expect(next).toHaveBeenCalledWith(other, ref);
    expect(next).toHaveBeenCalledTimes(1);
  });
  it("fails the record when the database refuses it, without leaking the message", async () => {
    const rpc = vi.fn(async () => ({
      data: null,
      error: { code: "P0001", message: "secret detail" },
    }));
    const sink = createSalesSink({ rpc });
    await expect(sink(hour("2026-12-18T12:00", 100), ref)).rejects.toThrow(
      /^integration sales: P0001$/,
    );
  });
});

describe("a practice till sync through the runner", () => {
  it("writes every hour of the practice till's sales for the run", async () => {
    const { memoryStore } = await import("./store");
    const { runClaimedSync } = await import("./runner");
    const { integrationRegistry } = await import("./index");
    const { readIntegrationFlags } = await import("./flags");
    const m = memoryStore({
      c1: {
        organisationId: "org-1",
        locationId: "loc-1",
        provider: "mock_epos",
        config: {},
        credential: null,
      },
    });
    const run = m.queueRun("c1");
    const rpc = vi.fn(async () => ({ data: 1, error: null }));
    const result = await runClaimedSync(run, {
      store: m.store,
      registry: integrationRegistry,
      flags: readIntegrationFlags({
        INTEGRATIONS_ENABLED: "true",
        INTEGRATIONS_PROVIDERS: "mock_epos",
        NODE_ENV: "test",
      }),
      today: "2026-12-18",
      sink: createSalesSink({ rpc }),
      log: () => undefined,
      retry: { sleep: async () => undefined },
    });
    expect(result.status).toBe("succeeded");
    expect(rpc).toHaveBeenCalledTimes(3);
    expect(rpc).toHaveBeenCalledWith("integration_write_sales", {
      p_run: run,
      p_rows: [
        { starts_at: "2026-12-18T18:00:00.000Z", net_pence: 92400, covers: 52, transactions: 34 },
      ],
    });
  });
});
