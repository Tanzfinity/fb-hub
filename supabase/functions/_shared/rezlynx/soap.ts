// RezLynx (Guestline) SOAP: builds request envelopes and reads replies.
// Element names follow Guestline's documented examples (developers.guestline.com, Rezlynx API:
// LogIn, LogOut, pmsbkg_BookingSearch). Pure: no Deno or Node APIs. Replies are reduced to
// counts and dates while parsing; names, contacts, room numbers and costs are never kept.
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { BOOKING_STATUSES, type Reservation } from "./types.ts";

const NS = "http://tempuri.org/RLXSOAP19/RLXSOAP19";

export type Method = "LogIn" | "LogOut" | "pmsbkg_BookingSearch";

/** Our own codes for replies that carry no RezLynx ExceptionCode. */
export type LocalCode = "soap_fault" | "unexpected_reply";

/** The SOAPAction header value for a method. */
export function soapAction(method: Method): string {
  return `${NS}/${method}`;
}

export function soapActionUrl(endpoint: string, method: Method): string {
  return `${endpoint}?soapAction=${soapAction(method)}`;
}

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// SOAP 1.1 envelope, as in the portal's full-envelope examples.
function envelope(body: string): string {
  return (
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" ' +
    'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<soap:Body>${body}</soap:Body></soap:Envelope>`
  );
}

export function loginEnvelope(c: {
  siteId: string;
  interfaceId: number;
  operatorCode: string;
  password: string;
}): string {
  if (!Number.isInteger(c.interfaceId)) throw new Error("InterfaceID must be a whole number");
  return envelope(
    `<LogIn xmlns="${NS}">` +
      `<SiteID>${esc(c.siteId)}</SiteID>` +
      `<InterfaceID>${c.interfaceId}</InterfaceID>` +
      `<OperatorCode>${esc(c.operatorCode)}</OperatorCode>` +
      `<Password>${esc(c.password)}</Password>` +
      `</LogIn>`,
  );
}

export function logoutEnvelope(sessionId: string): string {
  return envelope(`<LogOut xmlns="${NS}"><SessionID>${esc(sessionId)}</SessionID></LogOut>`);
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function dateFilter(name: string, day: string | undefined): string {
  if (day === undefined) return `<${name} xsi:nil="true" />`;
  if (!DAY.test(day)) throw new Error(`${name} must be YYYY-MM-DD`);
  return `<${name}>${day}T00:00:00</${name}>`;
}

/**
 * Every filter is sent, as Guestline recommends, in the order of the documented example.
 * Unused ones are empty or nil; BookingType is nil (all types; counting keeps Bedroom only).
 */
export function bookingSearchEnvelope(
  sessionId: string,
  f: {
    status: Reservation["status"];
    arrivalDate?: string;
    departureDate?: string;
    limit: number;
  },
): string {
  if (!BOOKING_STATUSES.includes(f.status)) throw new Error("Unknown booking status");
  if (!Number.isInteger(f.limit) || f.limit < 1)
    throw new Error("Limit must be a positive integer");
  return envelope(
    `<pmsbkg_BookingSearch xmlns="${NS}">` +
      `<SessionID>${esc(sessionId)}</SessionID>` +
      "<Filters>" +
      "<BookRef />" +
      '<RoomPickID xsi:nil="true" />' +
      "<Forename />" +
      "<Surname />" +
      "<ForenameOrSurname />" +
      "<ProfileRef />" +
      "<LoyaltyID />" +
      `<BookingStatus><BookingSearchBookingStatus>${f.status}</BookingSearchBookingStatus></BookingStatus>` +
      "<GroupAllotmentRef />" +
      "<MultiRoomReference />" +
      "<RoomID />" +
      dateFilter("ArrivalDate", f.arrivalDate) +
      dateFilter("DepartureDate", f.departureDate) +
      '<CreationDate xsi:nil="true" />' +
      '<BookingType xsi:nil="true" />' +
      '<ShiftAllowances xsi:nil="true" />' +
      `<Limit>${f.limit}</Limit>` +
      "<CRSRef />" +
      "<ReturnAllGuestsInNameSearches>true</ReturnAllGuestsInNameSearches>" +
      '<LastEditFrom xsi:nil="true" />' +
      '<LastEditTo xsi:nil="true" />' +
      '<CreatedFrom xsi:nil="true" />' +
      '<CreatedTo xsi:nil="true" />' +
      '<SystemSource xsi:nil="true" />' +
      '<DistributionChannelID xsi:nil="true" />' +
      '<PreCheckIn xsi:nil="true" />' +
      "<RezlynxCRS />" +
      "<IncludeMasterBookings>false</IncludeMasterBookings>" +
      "</Filters>" +
      "</pmsbkg_BookingSearch>",
  );
}

type Node = Record<string, unknown>;

const parser = new XMLParser({
  ignoreAttributes: true,
  removeNSPrefix: true,
  ignoreDeclaration: true,
  parseTagValue: false,
  // Entities are never expanded: text values keep "&lt;", "&amp;" etc. as sent. Only counts,
  // dates and plain codes are read, so nothing needs decoding.
  processEntities: false,
  isArray: (_name: string, jpath: string) =>
    jpath.endsWith(".Reservations.Reservation") || jpath.endsWith(".Guests.Guest"),
});

const isNode = (v: unknown): v is Node => typeof v === "object" && v !== null && !Array.isArray(v);

type Read = { ok: true; node: Node } | { ok: false; code: string };

/** Finds `<method>Response` (bare or inside a SOAP envelope) and checks its ExceptionCode. */
function readReply(xml: string, method: Method): Read {
  const bad = { ok: false as const, code: "unexpected_reply" satisfies LocalCode };
  // RezLynx replies never need a DTD; refusing one blocks entity-expansion attacks outright.
  if (/<!doctype/i.test(xml)) return bad;
  if (XMLValidator.validate(xml) !== true) return bad;
  let doc: unknown;
  try {
    doc = parser.parse(xml);
  } catch {
    return bad;
  }
  if (!isNode(doc)) return bad;
  let body: Node = doc;
  if (isNode(doc.Envelope)) {
    if (!isNode(doc.Envelope.Body)) return bad;
    body = doc.Envelope.Body;
  }
  if (body.Fault !== undefined) return { ok: false, code: "soap_fault" satisfies LocalCode };
  const node = body[`${method}Response`];
  if (!isNode(node)) return bad;
  const result = node[`${method}Result`];
  if (!isNode(result)) return bad;
  const code = typeof result.ExceptionCode === "string" ? result.ExceptionCode.trim() : "";
  if (code === "") return bad;
  if (code !== "0") return { ok: false, code };
  return { ok: true, node };
}

export function parseLogin(
  xml: string,
): { ok: true; sessionId: string } | { ok: false; code: string } {
  const r = readReply(xml, "LogIn");
  if (!r.ok) return r;
  const id = r.node.SessionID;
  if (typeof id !== "string" || id.trim() === "") return { ok: false, code: "unexpected_reply" };
  return { ok: true, sessionId: id.trim() };
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

export function parseBookingSearch(
  xml: string,
): { ok: true; reservations: Reservation[] } | { ok: false; code: string } {
  const r = readReply(xml, "pmsbkg_BookingSearch");
  if (!r.ok) return r;
  const bad = { ok: false as const, code: "unexpected_reply" };

  const results = r.node.SearchResults;
  const list =
    isNode(results) && isNode(results.Reservations) ? results.Reservations.Reservation : [];
  if (!Array.isArray(list)) return bad;

  const reservations: Reservation[] = [];
  for (const item of list) {
    if (!isNode(item)) return bad;
    // The documented reply spells it RoomPickId; the field table says RoomPickID.
    const pick = text(item.RoomPickId ?? item.RoomPickID);
    const status = text(item.BookingStatus);
    const bookRef = text(item.BookRef);
    const arrival = text(item.Arrival);
    const departure = text(item.Departure);
    if (!bookRef || !/^\d+$/.test(pick) || !arrival || !departure) return bad;
    if (!(BOOKING_STATUSES as readonly string[]).includes(status)) return bad;
    const guests = isNode(item.Guests) && Array.isArray(item.Guests.Guest) ? item.Guests.Guest : [];
    // Copy only these fields: names, contacts, room numbers and costs are dropped here.
    reservations.push({
      bookRef,
      roomPick: Number(pick),
      type: text(item.BookingType),
      status: status as Reservation["status"],
      arrival,
      departure,
      guests: guests.length,
    });
  }
  return { ok: true, reservations };
}
