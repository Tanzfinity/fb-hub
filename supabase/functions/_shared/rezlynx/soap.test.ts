import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  bookingSearchEnvelope,
  loginEnvelope,
  logoutEnvelope,
  parseBookingSearch,
  parseLogin,
  soapActionUrl,
} from "./soap.ts";
import { countDays } from "./count.ts";

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

const NS = "http://tempuri.org/RLXSOAP19/RLXSOAP19";

// The documented SOAP 1.1 envelope (pmsavl_AvailAndRateV2 example on the Guestline portal).
const inEnvelope = (body: string) =>
  `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${body.replace(/<!--[\s\S]*?-->/, "")}</soap:Body></soap:Envelope>`;

const creds = { siteId: "SITE1", interfaceId: 355, operatorCode: "OPERATOR", password: "secret" };

describe("envelopes", () => {
  it("builds the LogIn envelope in the RezLynx namespace", () => {
    const xml = loginEnvelope(creds);
    expect(xml).toContain('xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"');
    expect(xml).toContain(`<LogIn xmlns="${NS}">`);
    expect(xml).toContain("<SiteID>SITE1</SiteID>");
    expect(xml).toContain("<InterfaceID>355</InterfaceID>");
    expect(xml).toContain("<OperatorCode>OPERATOR</OperatorCode>");
    expect(xml).toContain("<Password>secret</Password>");
  });

  it("escapes XML special characters in credentials", () => {
    const xml = loginEnvelope({
      siteId: "A&B",
      interfaceId: 1,
      operatorCode: "<op>",
      password: `p"w'&<>`,
    });
    expect(xml).toContain("<SiteID>A&amp;B</SiteID>");
    expect(xml).toContain("<OperatorCode>&lt;op&gt;</OperatorCode>");
    expect(xml).toContain("<Password>p&quot;w&apos;&amp;&lt;&gt;</Password>");
  });

  it("rejects an interface ID that is not a whole number", () => {
    expect(() => loginEnvelope({ ...creds, interfaceId: 1.5 })).toThrow();
  });

  it("builds the booking search with every filter, all guests and no booking type", () => {
    const xml = bookingSearchEnvelope("sess-1", {
      status: "PreArrival",
      arrivalDate: "2026-07-01",
      limit: 1000,
    });
    expect(xml).toContain(`<pmsbkg_BookingSearch xmlns="${NS}">`);
    expect(xml).toContain("<SessionID>sess-1</SessionID>");
    expect(xml).toContain(
      "<BookingStatus><BookingSearchBookingStatus>PreArrival</BookingSearchBookingStatus></BookingStatus>",
    );
    expect(xml).toContain("<ArrivalDate>2026-07-01T00:00:00</ArrivalDate>");
    expect(xml).toContain('<DepartureDate xsi:nil="true" />');
    expect(xml).toContain('<BookingType xsi:nil="true" />');
    expect(xml).toContain("<Limit>1000</Limit>");
    expect(xml).toContain("<ReturnAllGuestsInNameSearches>true</ReturnAllGuestsInNameSearches>");
    expect(xml).toContain("<IncludeMasterBookings>false</IncludeMasterBookings>");
    expect(xml).toContain('xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"');
  });

  it("rejects a malformed search date", () => {
    expect(() =>
      bookingSearchEnvelope("s", { status: "CheckedOut", departureDate: "01/07/2026", limit: 10 }),
    ).toThrow();
  });

  it("builds the LogOut envelope", () => {
    const xml = logoutEnvelope("a&b");
    expect(xml).toContain(`<LogOut xmlns="${NS}">`);
    expect(xml).toContain("<SessionID>a&amp;b</SessionID>");
  });

  it("builds the documented SOAP action URL", () => {
    expect(soapActionUrl("https://developers.azure-api.net/rezlynx-web-service/", "LogIn")).toBe(
      "https://developers.azure-api.net/rezlynx-web-service/?soapAction=http://tempuri.org/RLXSOAP19/RLXSOAP19/LogIn",
    );
  });
});

describe("parseLogin", () => {
  it("reads the SessionID from the documented reply, bare or in an envelope", () => {
    const ok = { ok: true, sessionId: "4e198586-f1fd-4387-aee5-fd3944e81b18" };
    expect(parseLogin(fixture("login-response.xml"))).toEqual(ok);
    expect(parseLogin(inEnvelope(fixture("login-response.xml")))).toEqual(ok);
  });

  it("gives the exception code when the sign-in fails", () => {
    expect(parseLogin(fixture("login-error.xml"))).toEqual({ ok: false, code: "1" });
  });

  it("reports a SOAP fault and an unreadable reply", () => {
    const fault = `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><soap:Fault><faultcode>soap:Server</faultcode><faultstring>x</faultstring></soap:Fault></soap:Body></soap:Envelope>`;
    expect(parseLogin(fault)).toEqual({ ok: false, code: "soap_fault" });
    expect(parseLogin("not xml <")).toEqual({ ok: false, code: "unexpected_reply" });
    expect(parseLogin("<Other />")).toEqual({ ok: false, code: "unexpected_reply" });
  });
});

describe("parseBookingSearch", () => {
  const names = ["Fictiona", "Examplename", "Placido", "Sampleperson", "PF0000"];

  it("turns the documented reply into reservations without any names", () => {
    const xml = fixture("booking-search-response.xml");
    for (const n of names) expect(xml).toContain(n);

    const result = parseBookingSearch(xml);
    expect(result).toEqual({
      ok: true,
      reservations: [
        {
          bookRef: "BK000018",
          roomPick: 1,
          type: "Bedroom",
          status: "PreArrival",
          arrival: "2017-09-04T00:00:00",
          departure: "2017-09-05T00:00:00",
          guests: 1,
        },
        {
          bookRef: "BK000019",
          roomPick: 1,
          type: "Bedroom",
          status: "PreArrival",
          arrival: "2017-09-06T00:00:00",
          departure: "2017-09-07T00:00:00",
          guests: 1,
        },
      ],
    });
    const json = JSON.stringify(result);
    for (const n of names) expect(json).not.toContain(n);
    for (const field of ["80.0000", "66.6600", "DBL_STANDARD", "112"]) {
      expect(json).not.toContain(field);
    }
    expect(parseBookingSearch(inEnvelope(xml))).toEqual(result);
  });

  it("counts every Guest entry", () => {
    // Repeat the documented <Guest> block of the first reservation (same element names).
    const xml = fixture("booking-search-response.xml");
    const guest = xml.match(/<Guest>[\s\S]*?<\/Guest>/)![0];
    const result = parseBookingSearch(xml.replace(guest, guest + guest + guest));
    expect(result.ok && result.reservations.map((r) => r.guests)).toEqual([3, 1]);
  });

  it("reads an empty result set", () => {
    const xml = fixture("booking-search-response.xml").replace(
      /<Reservations>[\s\S]*<\/Reservations>/,
      "<Reservations />",
    );
    expect(parseBookingSearch(xml)).toEqual({ ok: true, reservations: [] });
  });

  it("gives code 7007 for an expired session", () => {
    expect(parseBookingSearch(fixture("booking-search-session-expired.xml"))).toEqual({
      ok: false,
      code: "7007",
    });
  });

  it("refuses a reservation with an unknown status rather than miscounting", () => {
    const xml = fixture("booking-search-response.xml").replace(
      "<BookingStatus>PreArrival</BookingStatus>",
      "<BookingStatus>Somewhere</BookingStatus>",
    );
    expect(parseBookingSearch(xml)).toEqual({ ok: false, code: "unexpected_reply" });
  });
});

describe("hostile or unusual replies", () => {
  const doctype = (xml: string) =>
    `<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;">]>${xml.replace(/<!--[\s\S]*?-->/, "")}`;

  it("rejects any reply with a DOCTYPE before parsing", () => {
    const bad = { ok: false, code: "unexpected_reply" };
    expect(parseLogin(doctype(fixture("login-response.xml")))).toEqual(bad);
    expect(parseBookingSearch(doctype(fixture("booking-search-response.xml")))).toEqual(bad);
    expect(parseLogin(`<!doctype x>${fixture("login-response.xml")}`)).toEqual(bad);
  });

  it("does not expand entities: text values keep them as sent", () => {
    // processEntities is off, so "&lt;" stays literal; the parser never decodes entity text.
    const xml = fixture("login-response.xml").replace(
      "4e198586-f1fd-4387-aee5-fd3944e81b18",
      "a&lt;b&amp;c",
    );
    expect(parseLogin(xml)).toEqual({ ok: true, sessionId: "a&lt;b&amp;c" });
  });

  it("reads a single Reservation without Guests inside a full SOAP envelope", () => {
    const xml = fixture("booking-search-response.xml");
    const first = xml.match(/<Reservation>[\s\S]*?<\/Reservation>/)![0];
    const single = xml
      .replace(/<Reservations>[\s\S]*<\/Reservations>/, `<Reservations>${first}</Reservations>`)
      .replace(/<Guests>[\s\S]*?<\/Guests>/, "");
    const result = parseBookingSearch(inEnvelope(single));
    expect(result.ok && result.reservations).toEqual([
      {
        bookRef: "BK000018",
        roomPick: 1,
        type: "Bedroom",
        status: "PreArrival",
        arrival: "2017-09-04T00:00:00",
        departure: "2017-09-05T00:00:00",
        guests: 0,
      },
    ]);
    // The parser reports the Guests entries (none); counting treats a room as at least 1 guest.
    const [d] = countDays(
      result.ok ? result.reservations : [],
      { start: "2017-09-04", days: 1 },
      "2017-09-04",
    );
    expect(d.arrivals_rooms).toBe(1);
    expect(d.arrivals_guests).toBe(1);
  });
});
