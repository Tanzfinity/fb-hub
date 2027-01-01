/**
 * Tells the Taventra Console that something broke (private.app_faults), without an outside service.
 * Only a route pattern or the name of a part, a digest or code, the release and a count leave here:
 * never a message, an address, a person or a business. It can never slow or break the work it reports:
 * it gives up after two seconds and swallows every failure.
 */
import { isRefusal } from "@/core/permissions";
import type { LogFields } from "./logger";

export type FaultKind = "page" | "route" | "action" | "proxy" | "part";
export type Fault = { kind: FaultKind; route: string; digest: string };

/** The same fault is sent at most once a minute from one server; the rest are counted with the next. */
const EVERY_MS = 60_000;
/** And no more than this many reports a minute from one server, whatever breaks. */
const PER_MINUTE = 20;
/** Faults remembered at once: a server lives long, and its list must not grow. */
const MAX = 200;
const KINDS = new Set(["page", "route", "action", "proxy", "part"]);

const held = new Map<string, { until: number; more: number }>();
let minute = { until: 0, sent: 0 };

export function forgetFaults() {
  held.clear();
  minute = { until: 0, sent: 0 };
}

const text = (v: unknown) => (typeof v === "string" && v ? v : undefined);

/** What a log line says about a fault, or null when it is not one (a visitor who left the page). */
export function faultOf(msg: string, fields: LogFields): Fault | null {
  const error = (fields.error ?? {}) as { digest?: unknown; code?: unknown; name?: unknown };
  if (error.name === "AbortError" || error.name === "ResponseAborted") return null;
  const digest =
    text(fields.digest) ??
    text(error.digest) ??
    text(fields.code) ??
    text(error.code) ??
    text(error.name) ??
    "none";
  // A redirect, "not found" or "You don't have access" (isRefusal): the app worked.
  if (digest.startsWith("NEXT_") || isRefusal(digest)) return null;
  const kind = text(fields.kind);
  return {
    kind: kind && KINDS.has(kind) ? (kind as FaultKind) : fields.module ? "action" : "part",
    route: text(fields.route) ?? [msg, text(fields.action)].filter(Boolean).join(" "),
    digest: digest.slice(0, 64),
  };
}

/** How many to report now for this fault: 0 while it is held back. */
export function toSend(fault: Fault, now = Date.now()): number {
  const key = `${fault.kind} ${fault.route} ${fault.digest}`;
  const known = held.get(key);
  if (known && known.until > now) {
    known.more++;
    return 0;
  }
  if (minute.until <= now) minute = { until: now + 60_000, sent: 0 };
  if (minute.sent >= PER_MINUTE) return 0;
  minute.sent++;
  if (held.size >= MAX) held.clear();
  held.set(key, { until: now + EVERY_MS, more: 0 });
  return 1 + (known?.more ?? 0);
}

export async function reportFault(msg: string, fields: LogFields): Promise<void> {
  try {
    if (process.env.NODE_ENV !== "production") return;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    const fault = faultOf(msg, fields);
    if (!url || !key || !fault) return;
    const count = toSend(fault);
    if (!count) return;
    await fetch(`${url}/rest/v1/rpc/record_app_fault`, {
      method: "POST",
      headers: { apikey: key, "content-type": "application/json" },
      body: JSON.stringify({
        p_kind: fault.kind,
        p_route: fault.route,
        p_digest: fault.digest,
        p_release: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || "unknown",
        p_count: count,
        // Set only when the owner has closed the report to this server (docs/ACTIVATION.md).
        ...(process.env.FAULT_REPORT_SECRET ? { p_proof: process.env.FAULT_REPORT_SECRET } : {}),
      }),
      signal: AbortSignal.timeout(2000),
      cache: "no-store",
    });
  } catch {
    // The database may be what broke: the line in the server's log stays.
  }
}
