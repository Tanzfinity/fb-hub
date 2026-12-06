// One RezLynx sync for a claimed job (spec §8.2–8.3): LogIn, the booking searches, LogOut,
// then the daily counts. Pure apart from the injected `post`, so Vitest can drive it; the
// pms-sync Edge Function supplies the real HTTP call, its timeouts and the database writes.
// Nothing here logs, and replies are reduced to counts and dates by the parser.
import { countDays, isPartial, SEARCH_LIMIT } from "./count.ts";
import {
  bookingSearchEnvelope,
  loginEnvelope,
  logoutEnvelope,
  parseBookingSearch,
  parseLogin,
  soapAction,
  soapActionUrl,
  type Method,
} from "./soap.ts";
import type { DayCounts, Reservation } from "./types.ts";

/** A row returned by public.pms_claim_job. */
export type ClaimedJob = {
  connection_id: string;
  site_id: string;
  interface_id: number;
  operator_code: string;
  password: string;
  endpoint_url: string;
  /** London dates, YYYY-MM-DD, both inclusive. */
  window_start: string;
  window_end: string;
};

/** Sends one SOAP request. Rejects with AbortError/TimeoutError when it runs out of time. */
export type Post = (
  url: string,
  action: string,
  body: string,
) => Promise<{ status: number; text: string }>;

export type FailCode = "auth" | "timeout" | "fault";

export type SyncResult =
  { ok: true; days: DayCounts[]; partial: boolean } | { ok: false; code: FailCode };

/** Replies larger than this are refused before parsing (ruling R7). */
export const MAX_REPLY_BYTES = 5 * 1024 * 1024;

/** The only host a RezLynx endpoint may be on (the SQL allow-list is the first check). */
export const ALLOWED_HOST = "developers.azure-api.net";

/** RezLynx ExceptionCode for an expired session. */
const SESSION_EXPIRED = "7007";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

class Fail extends Error {
  constructor(readonly code: FailCode) {
    super(code);
  }
}

function allowedEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && u.hostname === ALLOWED_HOST && u.port === "";
  } catch {
    return false;
  }
}

/** Whole days from start to end inclusive, or 0 when the dates are not valid. */
function windowDays(start: string, end: string): number {
  if (!DAY.test(start) || !DAY.test(end)) return 0;
  const ms = Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`);
  return Number.isFinite(ms) ? ms / 86_400_000 + 1 : 0;
}

function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

const isTimeout = (e: unknown) =>
  e instanceof Error && (e.name === "AbortError" || e.name === "TimeoutError");

export async function runSync(job: ClaimedJob, post: Post, today: string): Promise<SyncResult> {
  const days = windowDays(job.window_start, job.window_end);
  if (!allowedEndpoint(job.endpoint_url) || !DAY.test(today) || days < 1 || days > 31) {
    return { ok: false, code: "fault" };
  }

  const call = async (method: Method, body: string): Promise<string> => {
    let reply: { status: number; text: string };
    try {
      reply = await post(soapActionUrl(job.endpoint_url, method), soapAction(method), body);
    } catch (e) {
      throw new Fail(isTimeout(e) ? "timeout" : "fault");
    }
    if (reply.status < 200 || reply.status > 299) throw new Fail("fault");
    if (new TextEncoder().encode(reply.text).byteLength > MAX_REPLY_BYTES) throw new Fail("fault");
    return reply.text;
  };

  const logIn = async (): Promise<string> => {
    const r = parseLogin(
      await call(
        "LogIn",
        loginEnvelope({
          siteId: job.site_id,
          interfaceId: job.interface_id,
          operatorCode: job.operator_code,
          password: job.password,
        }),
      ),
    );
    if (r.ok) return r.sessionId;
    // A RezLynx ExceptionCode is a refusal; our own codes mean the reply was not understood.
    throw new Fail(/^\d+$/.test(r.code) ? "auth" : "fault");
  };

  // CheckedOut first, then Resident, then PreArrival: counting keeps the first copy of a
  // booking, so the most advanced status wins.
  const searches: Parameters<typeof bookingSearchEnvelope>[1][] = [
    { status: "CheckedOut", departureDate: today, limit: SEARCH_LIMIT },
    { status: "Resident", limit: SEARCH_LIMIT },
    ...Array.from({ length: days }, (_, i) => ({
      status: "PreArrival" as const,
      arrivalDate: addDays(job.window_start, i),
      limit: SEARCH_LIMIT,
    })),
  ];

  let session: string | undefined;
  try {
    session = await logIn();
    let loggedInAgain = false;
    let partial = false;
    const reservations: Reservation[] = [];
    for (const filters of searches) {
      for (;;) {
        const r = parseBookingSearch(
          await call("pmsbkg_BookingSearch", bookingSearchEnvelope(session, filters)),
        );
        if (r.ok) {
          if (isPartial(r.reservations.length, filters.limit)) partial = true;
          reservations.push(...r.reservations);
          break;
        }
        if (r.code !== SESSION_EXPIRED || loggedInAgain) throw new Fail("fault");
        loggedInAgain = true;
        session = undefined;
        session = await logIn();
      }
    }
    return {
      ok: true,
      days: countDays(reservations, { start: job.window_start, days }, today),
      partial,
    };
  } catch (e) {
    return { ok: false, code: e instanceof Fail ? e.code : "fault" };
  } finally {
    if (session !== undefined) {
      try {
        await post(
          soapActionUrl(job.endpoint_url, "LogOut"),
          soapAction("LogOut"),
          logoutEnvelope(session),
        );
      } catch {
        // LogOut is best effort: the session expires on its own.
      }
    }
  }
}
