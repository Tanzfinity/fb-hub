import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  runSync,
  type ClaimedJob,
  type Post,
} from "../../../../supabase/functions/_shared/rezlynx/run.ts";
import { IntegrationError } from "../errors";
import { integrationRegistry } from "../index";
import { noNetwork, type SyncContext, type Transport } from "../types";
import { mockPayroll, mockPms } from "./mock";
import { rezlynx, type RezlynxConfig } from "./rezlynx";

const TODAY = "2017-09-04";
const ENDPOINT = "https://developers.azure-api.net/rezlynx-web-service/";
const NS = "http://tempuri.org/RLXSOAP19/RLXSOAP19";
const fixture = (name: string) =>
  readFileSync(
    new URL(`../../../../supabase/functions/_shared/rezlynx/fixtures/${name}`, import.meta.url),
    "utf8",
  ).replace(/<!--[\s\S]*?-->/, "");

const ctx = <C>(config: C, over: Partial<SyncContext<C>> = {}): SyncContext<C> => ({
  connectionId: "11111111-1111-4111-8111-111111111111",
  organisationId: "org",
  locationId: null,
  config,
  credential: null,
  transport: noNetwork,
  today: TODAY,
  ...over,
});

describe("mock providers", () => {
  it("never touch the network and return data-minimised fixtures", async () => {
    for (const p of integrationRegistry.list().filter((x) => x.isMock && x.sync)) {
      const result = await p.sync!(ctx({ simulate: "none" }));
      expect(result.records.length).toBeGreaterThan(0);
      const keys = result.records.flatMap((r) => Object.keys(r.data));
      // no personal or sensitive fields in any fixture
      for (const k of keys)
        expect(k).not.toMatch(
          /name_first|surname|email|phone|address|dob|health|allerg|card|guest_name/,
        );
    }
  });

  it("can fail on purpose with each error code", async () => {
    for (const simulate of ["timeout", "auth", "rate_limited", "fault"] as const) {
      await expect(mockPms.sync!(ctx({ simulate }))).rejects.toMatchObject({ code: simulate });
    }
    expect((await mockPms.sync!(ctx({ simulate: "partial" as const }))).partial).toBe(true);
  });

  it("are listed as mocks and the payroll mock sends or makes files, and reads nothing", () => {
    expect(mockPms.isMock).toBe(true);
    expect(mockPayroll.capabilities).toEqual({
      pull: false,
      webhooks: false,
      push: true,
      fileExport: true,
    });
    expect(mockPayroll.sync).toBeUndefined();
  });
});

describe("RezLynx adapter", () => {
  const config: RezlynxConfig = {
    siteId: "SITE1",
    interfaceId: 355,
    operatorCode: "OPERATOR",
    endpointUrl: ENDPOINT,
  };
  const logoutOk = `<LogOutResponse xmlns="${NS}"><LogOutResult><ExceptionCode>0</ExceptionCode></LogOutResult></LogOutResponse>`;
  const searchEmpty =
    `<pmsbkg_BookingSearchResponse xmlns="${NS}"><pmsbkg_BookingSearchResult><ExceptionCode>0</ExceptionCode>` +
    `</pmsbkg_BookingSearchResult><SearchResults><Reservations /></SearchResults></pmsbkg_BookingSearchResponse>`;

  /** Fake RezLynx replies from the repository's fixtures; records every call. */
  function fake(loginFixture = "login-response.xml") {
    const calls: { url: string; action: string; body: string }[] = [];
    const answer = (action: string, body: string) => {
      const method = action.slice(action.lastIndexOf("/") + 1);
      if (method === "LogIn") return { status: 200, text: fixture(loginFixture) };
      if (method === "LogOut") return { status: 200, text: logoutOk };
      if (
        /<BookingSearchBookingStatus>PreArrival</.test(body) &&
        body.includes(`<ArrivalDate>${TODAY}`)
      )
        return { status: 200, text: fixture("booking-search-response.xml") };
      return { status: 200, text: searchEmpty };
    };
    const post: Post = async (url, action, body) => {
      calls.push({ url, action, body });
      return answer(action, body);
    };
    const transport: Transport = async (r) => {
      calls.push({
        url: r.url,
        action: r.headers.SOAPAction.replace(/"/g, ""),
        body: String(r.body ?? ""),
      });
      return answer(r.headers.SOAPAction.replace(/"/g, ""), String(r.body ?? ""));
    };
    return { post, transport, calls };
  }

  it("gives exactly the counts runSync gives, over the same calls and window", async () => {
    const direct = fake();
    const job: ClaimedJob = {
      connection_id: "11111111-1111-4111-8111-111111111111",
      site_id: "SITE1",
      interface_id: 355,
      operator_code: "OPERATOR",
      password: "pw-Unique&S3cret",
      endpoint_url: ENDPOINT,
      window_start: TODAY,
      window_end: "2017-09-17",
    };
    const expected = await runSync(job, direct.post, TODAY);
    expect(expected.ok).toBe(true);

    const viaAdapter = fake();
    const result = await rezlynx.sync!(
      ctx(config, { credential: "pw-Unique&S3cret", transport: viaAdapter.transport }),
    );
    if (!expected.ok) throw new Error("fixture sync failed");
    expect(result.records).toHaveLength(14);
    expect(result.records.some((r) => Number(r.data.arrivals_rooms) > 0)).toBe(true);
    expect(result.partial).toBe(expected.partial);
    expect(result.records.map((r) => r.data)).toEqual(expected.days);
    expect(
      result.records.every((r) => r.externalType === "pms_day" && r.externalId === r.data.day),
    ).toBe(true);
    expect(viaAdapter.calls.map((c) => [c.url, c.action, c.body])).toEqual(
      direct.calls.map((c) => [c.url, c.action, c.body]),
    );
  });

  it("reports a refused sign-in as auth, and an endpoint off the allow-list as fault without calling it", async () => {
    const refused = fake("login-error.xml");
    await expect(
      rezlynx.sync!(ctx(config, { credential: "x", transport: refused.transport })),
    ).rejects.toMatchObject({ code: "auth" });
    const other = fake();
    await expect(
      rezlynx.sync!(
        ctx(
          { ...config, endpointUrl: "https://example.com/" },
          { credential: "x", transport: other.transport },
        ),
      ),
    ).rejects.toBeInstanceOf(IntegrationError);
    expect(other.calls).toHaveLength(0);
  });

  it("needs its credential and is not a mock", async () => {
    expect(rezlynx.isMock).toBe(false);
    expect(rezlynx.requiresCredential).toBe(true);
    await expect(rezlynx.sync!(ctx(config))).rejects.toMatchObject({ code: "config" });
  });
});
