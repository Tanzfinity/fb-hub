import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MAX_REPLY_BYTES, runSync, type ClaimedJob, type Post } from "./run.ts";
import { SEARCH_LIMIT } from "./count.ts";

const NS = "http://tempuri.org/RLXSOAP19/RLXSOAP19";
const ENDPOINT = "https://developers.azure-api.net/rezlynx-web-service/";
const PASSWORD = "pw-Unique&S3cret";

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8").replace(
    /<!--[\s\S]*?-->/,
    "",
  );

const job: ClaimedJob = {
  connection_id: "11111111-1111-4111-8111-111111111111",
  site_id: "SITE1",
  interface_id: 355,
  operator_code: "OPERATOR",
  password: PASSWORD,
  endpoint_url: ENDPOINT,
  window_start: "2017-09-04",
  window_end: "2017-09-17",
};
const TODAY = "2017-09-04";

const loginOk = (sessionId: string) =>
  `<LogInResponse xmlns="${NS}"><LogInResult><ExceptionCode>0</ExceptionCode></LogInResult>` +
  `<SessionID>${sessionId}</SessionID></LogInResponse>`;
const logoutOk = `<LogOutResponse xmlns="${NS}"><LogOutResult><ExceptionCode>0</ExceptionCode></LogOutResult></LogOutResponse>`;
const searchEmpty =
  `<pmsbkg_BookingSearchResponse xmlns="${NS}"><pmsbkg_BookingSearchResult><ExceptionCode>0</ExceptionCode>` +
  `</pmsbkg_BookingSearchResult><SearchResults><Reservations /></SearchResults></pmsbkg_BookingSearchResponse>`;

type Call = { url: string; action: string; body: string; method: string };
type Reply = { status: number; text: string } | Error;

/** A fake RezLynx: `answer` picks the reply for each call; every call is recorded. */
function fakeRezlynx(answer: (call: Call, n: number) => Reply | undefined) {
  const calls: Call[] = [];
  const post: Post = async (url, action, body) => {
    const method = action.slice(action.lastIndexOf("/") + 1);
    const call = { url, action, body, method };
    calls.push(call);
    const custom = answer(call, calls.length);
    if (custom instanceof Error) throw custom;
    if (custom) return custom;
    if (method === "LogIn") return { status: 200, text: fixture("login-response.xml") };
    if (method === "LogOut") return { status: 200, text: logoutOk };
    return { status: 200, text: searchEmpty };
  };
  return { post, calls };
}

const searchOf = (c: Call) => ({
  status: /<BookingSearchBookingStatus>(\w+)</.exec(c.body)?.[1],
  arrival: /<ArrivalDate>(\d{4}-\d{2}-\d{2})/.exec(c.body)?.[1],
  departure: /<DepartureDate>(\d{4}-\d{2}-\d{2})/.exec(c.body)?.[1],
});

const reservationXml = (i: number) =>
  `<Reservation><BookRef>BK${i}</BookRef><RoomPickId>1</RoomPickId><BookingType>Bedroom</BookingType>` +
  `<BookingStatus>Resident</BookingStatus><Arrival>2017-09-03T00:00:00</Arrival>` +
  `<Departure>2017-09-06T00:00:00</Departure><Guests /></Reservation>`;

describe("runSync", () => {
  it("logs in, searches, logs out and returns counts", async () => {
    const { post, calls } = fakeRezlynx((c) => {
      const s = searchOf(c);
      if (c.method === "pmsbkg_BookingSearch" && s.status === "PreArrival" && s.arrival === TODAY)
        return { status: 200, text: fixture("booking-search-response.xml") };
    });
    const result = await runSync(job, post, TODAY);

    expect(calls[0].method).toBe("LogIn");
    expect(calls.at(-1)?.method).toBe("LogOut");
    expect(calls.at(-1)?.body).toContain("4e198586-f1fd-4387-aee5-fd3944e81b18");
    const searches = calls.filter((c) => c.method === "pmsbkg_BookingSearch").map(searchOf);
    // CheckedOut first, then Resident, then PreArrival per arrival day: the first copy wins
    expect(searches[0]).toEqual({ status: "CheckedOut", arrival: undefined, departure: TODAY });
    expect(searches[1]).toEqual({ status: "Resident", arrival: undefined, departure: undefined });
    expect(searches.slice(2).map((s) => s.status)).toEqual(Array(14).fill("PreArrival"));
    expect(searches[2].arrival).toBe("2017-09-04");
    expect(searches[15].arrival).toBe("2017-09-17");
    expect(calls).toHaveLength(18);
    for (const c of calls) {
      expect(c.url).toBe(`${ENDPOINT}?soapAction=${NS}/${c.method}`);
      expect(c.action).toBe(`${NS}/${c.method}`);
    }

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.partial).toBe(false);
    expect(result.days).toHaveLength(14);
    expect(result.days[0].day).toBe("2017-09-04");
    expect(result.days[13].day).toBe("2017-09-17");
    expect(Object.keys(result.days[0]).sort()).toEqual(
      [
        "day",
        "arrivals_rooms",
        "arrivals_guests",
        "departures_rooms",
        "departures_guests",
        "departures_left_rooms",
        "inhouse_rooms",
        "inhouse_guests",
      ].sort(),
    );
    expect(result.days[0]).toMatchObject({ arrivals_rooms: 1, inhouse_rooms: 1 });
    expect(result.days[1]).toMatchObject({ departures_rooms: 1, departures_left_rooms: 1 });
    expect(result.days[2]).toMatchObject({ arrivals_rooms: 1, inhouse_guests: 1 });
    expect(result.days[5]).toMatchObject({ arrivals_rooms: 0, inhouse_rooms: 0 });
  });

  it("re-logs in once on 7007", async () => {
    let logins = 0;
    let searches = 0;
    const { post, calls } = fakeRezlynx((c) => {
      if (c.method === "LogIn") {
        logins += 1;
        return { status: 200, text: loginOk(`session-${logins}`) };
      }
      if (c.method === "pmsbkg_BookingSearch" && ++searches === 1)
        return { status: 200, text: fixture("booking-search-session-expired.xml") };
    });
    const result = await runSync(job, post, TODAY);

    expect(result.ok).toBe(true);
    expect(logins).toBe(2);
    const search = calls.filter((c) => c.method === "pmsbkg_BookingSearch");
    // the same (CheckedOut) search is retried with the new session
    expect(searchOf(search[0])).toEqual(searchOf(search[1]));
    expect(search[1].body).toContain("session-2");
    expect(search).toHaveLength(17);
    const logouts = calls.filter((c) => c.method === "LogOut");
    expect(logouts).toHaveLength(1);
    expect(logouts[0].body).toContain("session-2");
  });

  it("fails with fault when the session expires again after logging in again", async () => {
    const { post, calls } = fakeRezlynx((c) => {
      if (c.method === "pmsbkg_BookingSearch")
        return { status: 200, text: fixture("booking-search-session-expired.xml") };
    });
    expect(await runSync(job, post, TODAY)).toEqual({ ok: false, code: "fault" });
    expect(calls.filter((c) => c.method === "LogIn")).toHaveLength(2);
    expect(calls.at(-1)?.method).toBe("LogOut");
  });

  it("fails with auth when LogIn is refused", async () => {
    const { post, calls } = fakeRezlynx((c) => {
      if (c.method === "LogIn") return { status: 200, text: fixture("login-error.xml") };
    });
    expect(await runSync(job, post, TODAY)).toEqual({ ok: false, code: "auth" });
    expect(calls).toHaveLength(1);
  });

  it("fails with auth when logging in again is refused", async () => {
    let logins = 0;
    const { post } = fakeRezlynx((c) => {
      if (c.method === "LogIn" && ++logins === 2)
        return { status: 200, text: fixture("login-error.xml") };
      if (c.method === "pmsbkg_BookingSearch")
        return { status: 200, text: fixture("booking-search-session-expired.xml") };
    });
    expect(await runSync(job, post, TODAY)).toEqual({ ok: false, code: "auth" });
  });

  it("fails with timeout when post rejects with AbortError", async () => {
    const abort = new Error("The operation was aborted");
    abort.name = "AbortError";
    const { post, calls } = fakeRezlynx((c) => {
      if (c.method === "pmsbkg_BookingSearch") return abort;
    });
    expect(await runSync(job, post, TODAY)).toEqual({ ok: false, code: "timeout" });
    // it still logs out, as the session was opened
    expect(calls.at(-1)?.method).toBe("LogOut");
  });

  it("fails with timeout when post rejects with TimeoutError", async () => {
    const timeout = new Error("Signal timed out");
    timeout.name = "TimeoutError";
    const { post } = fakeRezlynx((c) => (c.method === "LogIn" ? timeout : undefined));
    expect(await runSync(job, post, TODAY)).toEqual({ ok: false, code: "timeout" });
  });

  it("never passes the password to anything but the LogIn body", async () => {
    const { post, calls } = fakeRezlynx(() => undefined);
    await runSync(job, post, TODAY);
    const escaped = "pw-Unique&amp;S3cret";
    expect(calls.length).toBeGreaterThan(2);
    for (const c of calls) {
      expect(c.url).not.toContain("S3cret");
      expect(c.action).not.toContain("S3cret");
      if (c.method === "LogIn") expect(c.body).toContain(`<Password>${escaped}</Password>`);
      else expect(c.body).not.toContain("S3cret");
    }
  });

  it("ignores a failed LogOut", async () => {
    const { post } = fakeRezlynx((c) => (c.method === "LogOut" ? new Error("reset") : undefined));
    const result = await runSync(job, post, TODAY);
    expect(result.ok).toBe(true);
  });

  it("marks the result partial when a reply holds SEARCH_LIMIT reservations", async () => {
    const full =
      `<pmsbkg_BookingSearchResponse xmlns="${NS}"><pmsbkg_BookingSearchResult><ExceptionCode>0</ExceptionCode>` +
      `</pmsbkg_BookingSearchResult><SearchResults><Reservations>` +
      Array.from({ length: SEARCH_LIMIT }, (_, i) => reservationXml(i)).join("") +
      `</Reservations></SearchResults></pmsbkg_BookingSearchResponse>`;
    const { post, calls } = fakeRezlynx((c) =>
      c.method === "pmsbkg_BookingSearch" && searchOf(c).status === "Resident"
        ? { status: 200, text: full }
        : undefined,
    );
    const result = await runSync(job, post, TODAY);
    expect(result.ok && result.partial).toBe(true);
    if (result.ok) {
      expect(result.days).toHaveLength(14);
      expect(result.days[0].inhouse_rooms).toBe(SEARCH_LIMIT);
    }
    expect(calls.find((c) => c.method === "pmsbkg_BookingSearch")?.body).toContain(
      `<Limit>${SEARCH_LIMIT}</Limit>`,
    );
  });

  it.each([
    ["an HTTP error", { status: 500, text: searchEmpty }],
    ["a SOAP fault", { status: 200, text: "<Envelope><Body><Fault /></Body></Envelope>" }],
    ["an unexpected reply", { status: 200, text: "<html>gateway</html>" }],
    ["a reply over 5 MB", { status: 200, text: " ".repeat(MAX_REPLY_BYTES + 1) }],
    ["an unknown RezLynx code", { status: 200, text: searchEmpty.replace(">0<", ">42<") }],
  ])("fails with fault on %s", async (_name, reply) => {
    const { post, calls } = fakeRezlynx((c) =>
      c.method === "pmsbkg_BookingSearch" ? reply : undefined,
    );
    expect(await runSync(job, post, TODAY)).toEqual({ ok: false, code: "fault" });
    expect(calls.at(-1)?.method).toBe("LogOut");
  });

  it("counts reply size in bytes, not characters", async () => {
    // 2-byte characters: under the limit in characters, over it in bytes
    const text = "é".repeat(MAX_REPLY_BYTES / 2 + 1);
    const { post } = fakeRezlynx((c) => (c.method === "LogIn" ? { status: 200, text } : undefined));
    expect(await runSync(job, post, TODAY)).toEqual({ ok: false, code: "fault" });
  });

  it("fails with fault on a post error that is not a timeout", async () => {
    const { post } = fakeRezlynx((c) => (c.method === "LogIn" ? new Error("dns") : undefined));
    expect(await runSync(job, post, TODAY)).toEqual({ ok: false, code: "fault" });
  });

  it.each([
    "https://evil.example.com/rezlynx-web-service/",
    "http://developers.azure-api.net/rezlynx-web-service/",
    "https://developers.azure-api.net.evil.example/",
    "not a url",
  ])("refuses the endpoint %s without calling it", async (endpoint_url) => {
    const { post, calls } = fakeRezlynx(() => undefined);
    expect(await runSync({ ...job, endpoint_url }, post, TODAY)).toEqual({
      ok: false,
      code: "fault",
    });
    expect(calls).toHaveLength(0);
  });

  it("refuses a window that is not 1 to 31 days", async () => {
    const { post, calls } = fakeRezlynx(() => undefined);
    const backwards = { ...job, window_end: "2017-09-01" };
    expect(await runSync(backwards, post, TODAY)).toEqual({ ok: false, code: "fault" });
    expect(calls).toHaveLength(0);
  });
});
