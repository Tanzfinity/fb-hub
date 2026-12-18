// Where till and hotel-system sales go: the sales store (public.sales_records), through
// integration_write_sales (service role only, for an open sync run). Records with entity type
// "sales_hour" (hour_start in London time, "YYYY-MM-DDTHH:00") or "sales_day" (day) carry net
// sales in pence, net of VAT, and optional covers, transactions and type of sale (stream).
// Every other record goes to the next sink. Runs under Node and Deno: explicit ".ts" imports.
import { IntegrationError } from "./errors.ts";
import type { RecordSink } from "./runner.ts";
import type { RpcClient } from "./store.ts";
import type { ExternalRecord } from "./types.ts";

export type SalesRow = {
  starts_at?: string;
  day?: string;
  net_pence: number;
  covers?: number;
  transactions?: number;
  stream?: string;
};

const LOCAL_HOUR = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):00(?::00)?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const STREAMS = new Set(["food_drink", "rooms", "events", "spa", "other"]);

function londonOffsetMinutes(at: number): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(at));
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"));
  return Math.round((asUtc - at) / 60_000);
}

/** A whole London hour ("2026-07-01T12:00") as a UTC ISO string; null if it is not one. */
export function londonHourToUtc(local: string): string | null {
  const m = LOCAL_HOUR.exec(local);
  if (!m) return null;
  const [y, mo, d, h] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23) return null;
  const wall = Date.UTC(y, mo - 1, d, h);
  const check = new Date(wall);
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  // Two passes settle the offset either side of a clock change.
  let utc = wall - londonOffsetMinutes(wall) * 60_000;
  utc = wall - londonOffsetMinutes(utc) * 60_000;
  return new Date(utc).toISOString();
}

function count(value: unknown, field: string): number | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new IntegrationError("validation", `sales ${field} not a whole number`);
  }
  return value;
}

/** The sales row for a record, or null when the record is not sales. Throws on bad values. */
export function salesRowFromRecord(record: ExternalRecord): SalesRow | null {
  if (record.entityType !== "sales_hour" && record.entityType !== "sales_day") return null;
  const data = record.data;
  const net = count(data.net_pence, "net_pence");
  if (net === undefined) throw new IntegrationError("validation", "sales without net_pence");
  const row: SalesRow =
    record.entityType === "sales_hour"
      ? { starts_at: londonHourToUtc(String(data.hour_start ?? "")) ?? "", net_pence: net }
      : { day: String(data.day ?? ""), net_pence: net };
  if (row.starts_at === "" || (row.day !== undefined && !DAY.test(row.day))) {
    throw new IntegrationError("validation", "sales without a whole hour or day");
  }
  const covers = count(data.covers, "covers");
  const transactions = count(data.transactions, "transactions");
  if (covers !== undefined) row.covers = covers;
  if (transactions !== undefined) row.transactions = transactions;
  if (data.stream !== undefined && data.stream !== null) {
    if (typeof data.stream !== "string" || !STREAMS.has(data.stream)) {
      throw new IntegrationError("validation", "sales with an unknown type");
    }
    row.stream = data.stream;
  }
  return row;
}

/** A sink that writes sales into the sales store and hands every other record to `next`. */
export function createSalesSink(db: RpcClient, next?: RecordSink): RecordSink {
  return async (record, ref) => {
    const row = salesRowFromRecord(record);
    if (!row) {
      if (next) await next(record, ref);
      return;
    }
    const r = await db.rpc("integration_write_sales", { p_run: ref.runId, p_rows: [row] });
    if (r.error) throw new Error(`integration sales: ${r.error.code ?? "error"}`);
  };
}
